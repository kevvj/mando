package app.mando.nativekit

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject

/** Vive solo mientras Claude trabaja: escucha al PC por el relé, avisa cuando termina o necesita algo y manda lo que se conteste ahí mismo. */
class Avisos : Service() {
  companion object {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("mando_avisos", Context.MODE_PRIVATE)
    /** Los avisos salen igual, pero sin sonido ni vibración. */
    fun callados(ctx: Context) = prefs(ctx).getBoolean("callados", false)
    fun callar(ctx: Context, si: Boolean) = prefs(ctx).edit().putBoolean("callados", si).apply()

    private const val FIJA = 4701
    private const val MAX_MS = 5 * 60 * 60_000L
    private const val ENVIAR_MS = 60_000L
    private const val SIN_CONEXION = "sin conexión con el PC"
    @Volatile private var vivo = false
    /** Chat que está en pantalla: de ese no hace falta avisar. */
    @Volatile var viendo = ""
    /** El PC que se está escuchando. */
    @Volatile private var direccion = ""
    /** Respuestas que todavía van en camino. */
    @Volatile private var enCamino = 0
    /** La app pidió parar: se para apenas salga lo que va en camino. */
    @Volatile private var dejando = false

    fun empezar(ctx: Context, url: String, clave: String, lista: String) {
      dejando = false
      // Con una respuesta en camino a otro PC se espera: la app lo vuelve a pedir en cada cambio.
      if (vivo && (direccion == url || enCamino > 0)) return
      ctx.startForegroundService(Intent(ctx, Avisos::class.java).putExtra("url", url).putExtra("clave", clave).putExtra("lista", lista))
    }

    fun parar(ctx: Context) {
      if (vivo && enCamino > 0) {
        dejando = true
        return
      }
      ctx.stopService(Intent(ctx, Avisos::class.java))
    }
  }

  /** Un chat tal como lo manda el PC. */
  private class Sesion(val datos: JSONObject) {
    val titulo: String = datos.getString("titulo")
    val estado: String = datos.getString("estado")
    val resumen: String = datos.optString("resumen")
    val ruta: String = datos.optString("ruta")
    /** El PC sabe recibir respuestas. */
    val responde = datos.optBoolean("responde")
    /** Terminó preguntando algo: «sino» o «abierta». */
    val cierre: String = datos.optString("cierre")
    private val q = datos.optJSONObject("pregunta")
    /** La pregunta abierta en pantalla (vacía si es algo más complejo). */
    val pregunta: String = q?.optString("id") ?: ""
    val texto: String = q?.optString("texto") ?: ""
    val sino = q?.optBoolean("sino") ?: false
    /** Se le puede escribir una respuesta propia. */
    val otra = q?.optBoolean("otra") ?: false
    val opciones: List<String> = q?.optJSONArray("opciones")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
  }

  /** Una respuesta sin confirmar por el PC. */
  private class Envio(val id: String, val s: Sesion, val datos: String, val dicho: String)

  private val mano = Handler(Looper.getMainLooper())
  private val http = OkHttpClient.Builder().pingInterval(50, TimeUnit.SECONDS).build()
  private var ws: WebSocket? = null
  private var despierto: PowerManager.WakeLock? = null
  private var url = ""
  private var clave = ByteArray(0)
  private var antes = mapOf<String, Sesion>()
  private var espera = 1000L
  private var llaveLista: SecretKeySpec? = null
  private val envios = linkedMapOf<String, Envio>()
  /** Chats avisados sin botones: si la pregunta se reconoce un momento después, se le ponen sin volver a sonar. */
  private val sinBotones = mutableSetOf<String>()
  /** Tras confirmar una respuesta, se espera a que Claude empiece a trabajar. */
  private var hasta = 0L
  /** El PC que se estaba escuchando cuando se contestó una notificación de otro: después se vuelve a él. */
  private class Otro(val url: String, val clave: ByteArray, val antes: Map<String, Sesion>)
  private var vuelta: Otro? = null
  /** Respuestas para otro PC que esperan su turno. */
  private val cola = ArrayDeque<Intent>()
  private val reconecta = Runnable { conectar() }

  override fun onBind(i: Intent?): IBinder? = null

  override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
    val nm = getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel("trabajando", "Claude trabajando", NotificationManager.IMPORTANCE_LOW))
    nm.createNotificationChannel(NotificationChannel("avisos", "Claude terminó o te necesita", NotificationManager.IMPORTANCE_HIGH))
    // Android no deja cambiarle el sonido a un canal ya creado: sin sonido es otro canal. También sale arriba.
    nm.createNotificationChannel(NotificationChannel("avisos-callados", "Claude terminó o te necesita (sin sonido)", NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null); enableVibration(false) })
    val n = fija(if (vivo) antes else i?.getStringExtra("lista")?.let { leer(it) } ?: emptyMap())
    if (Build.VERSION.SDK_INT >= 29) startForeground(FIJA, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(FIJA, n)
    if (i == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    // Si Android lo relanza después de matarlo, esa respuesta ya es vieja: no se repite.
    atender(i, i.hasExtra("n") && flags and START_FLAG_REDELIVERY == 0)
    return START_REDELIVER_INTENT
  }

  private fun atender(i: Intent, contesta: Boolean) {
    if (!vivo) arrancar(i)
    else if (i.getStringExtra("url") != url) {
      // Es de otro PC. Con una respuesta en camino, primero termina esa: por una conexión solo va lo de su PC.
      if (envios.isNotEmpty()) {
        if (contesta) cola.add(i)
        enCamino = envios.size + cola.size
        return
      }
      otro(i, contesta)
    }
    if (contesta) responder(i)
  }

  private fun arrancar(i: Intent) {
    vivo = true
    url = i.getStringExtra("url")!!
    direccion = url
    clave = i.getStringExtra("clave")!!.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    antes = leer(i.getStringExtra("lista")!!)
    despierto = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mando:avisos").apply { acquire(MAX_MS) }
    mano.postDelayed({ stopSelf() }, MAX_MS)
    conectar()
  }

  /** Ya está vivo y esto es de otro PC: lo pidió la app (se cambió de PC) o se contestó una notificación vieja. */
  private fun otro(i: Intent, contesta: Boolean) {
    if (!contesta) vuelta = null else if (vuelta == null) vuelta = Otro(url, clave, antes)
    pasar(i.getStringExtra("url")!!, i.getStringExtra("clave")!!.chunked(2).map { it.toInt(16).toByte() }.toByteArray(), leer(i.getStringExtra("lista")!!))
  }

  private fun pasar(nueva: String, k: ByteArray, lista: Map<String, Sesion>) {
    mano.removeCallbacks(reconecta)
    val vieja = ws
    ws = null
    llaveLista = null
    vieja?.cancel()
    url = nueva
    direccion = nueva
    clave = k
    antes = lista
    espera = 1000
    hasta = 0
    if (activos(lista).isNotEmpty()) getSystemService(NotificationManager::class.java).notify(FIJA, fija(lista))
    conectar()
  }

  // Android limita las horas de este tipo de servicio.
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    vivo = false
    direccion = ""
    enCamino = 0
    dejando = false
    mano.removeCallbacksAndMessages(null)
    ws?.cancel()
    ws = null
    http.dispatcher.executorService.shutdown()
    despierto?.let { if (it.isHeld) it.release() }
    super.onDestroy()
  }

  private fun leer(txt: String): Map<String, Sesion> {
    val a = JSONArray(txt)
    return (0 until a.length()).associate { k -> a.getJSONObject(k).let { it.getString("id") to Sesion(it) } }
  }

  private fun conectar() {
    var mia = ByteArray(0)
    var llave: SecretKeySpec? = null
    ws = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
      override fun onMessage(webSocket: WebSocket, text: String) {
        llave = null
        mano.post { if (webSocket === ws) llaveLista = null }
        if (text != "pc") return
        mia = ByteArray(17).also { SecureRandom().nextBytes(it) }
        webSocket.send(mia.toByteString())
      }

      override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
        val b = bytes.toByteArray()
        val k = llave
        if (k == null) {
          if (b.size != 16) return
          val h = MessageDigest.getInstance("SHA-512").digest("mando-avisos".toByteArray() + 0.toByte() + clave + mia + b)
          val nueva = SecretKeySpec(h.copyOf(32), "AES")
          llave = nueva
          mano.post {
            if (webSocket === ws) {
              llaveLista = nueva
              envios.values.forEach { mandar(it) }
            }
          }
          return
        }
        try {
          val c = Cipher.getInstance("AES/GCM/NoPadding")
          c.init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, b, 0, 12))
          val txt = String(c.doFinal(b, 12, b.size - 12), Charsets.UTF_8)
          if (txt.startsWith("{")) {
            val o = JSONObject(txt)
            mano.post { confirmar(o.getString("n"), o.optString("error")) }
            return
          }
          val ahora = leer(txt)
          mano.post {
            if (webSocket === ws) {
              espera = 1000
              comparar(ahora)
            }
          }
        } catch (e: Exception) {
          webSocket.cancel()
        }
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = otra(webSocket)

      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(1000, null)
        otra(webSocket)
      }
    })
  }

  private fun otra(cual: WebSocket) {
    mano.post {
      if (cual !== ws) return@post
      ws = null
      llaveLista = null
      mano.postDelayed(reconecta, espera)
      espera = minOf(espera * 2, 60_000L)
    }
  }

  private fun comparar(ahora: Map<String, Sesion>) {
    for ((id, a) in antes) {
      val b = ahora[id]
      if (b?.estado == "waiting") {
        // Otra pregunta seguida también se avisa.
        if (a.estado != "waiting" || (a.pregunta.isNotEmpty() && b.pregunta.isNotEmpty() && a.pregunta != b.pregunta)) necesita(id, b)
        else if (b.pregunta.isNotEmpty() && id in sinBotones) necesita(id, b, true)
        continue
      }
      // Ya se contestó: sus botones no sirven.
      if (a.estado == "waiting") {
        sinBotones.remove(id)
        if (envios.values.none { it.id == id }) getSystemService(NotificationManager::class.java).cancel(id, 1)
      }
      if (a.estado == "busy" && b?.estado != "busy") {
        val s = b ?: a
        val acciones = if (b == null) emptyList() else alTerminar(id, b)
        avisar(id, if (b == null) "La conversación se cerró" else if (b.cierre.isNotEmpty()) "Claude te pregunta" else "Claude terminó", s, b?.resumen ?: "", b != null, acciones)
      }
    }
    val clave = { l: Map<String, Sesion> -> activos(l).map { it.key to it.value.titulo } }
    if (clave(ahora) != clave(antes) && activos(ahora).isNotEmpty())
      getSystemService(NotificationManager::class.java).notify(FIJA, fija(ahora))
    antes = ahora
    quizasParar()
  }

  private fun activos(l: Map<String, Sesion>) = l.entries.filter { it.value.estado == "busy" }.ifEmpty { l.entries.filter { it.value.estado == "waiting" } }

  /** La fija: al tocarla vuelve a la app donde se dejó, sin llevar a ningún chat, y no se contesta (pueden trabajar varios a la vez). */
  private fun fija(l: Map<String, Sesion>): Notification {
    val a = activos(l)
    val n = armar("trabajando", if (a.size > 1) "Claude está trabajando en ${a.size} chats" else "Claude está trabajando", "Te aviso cuando termine").setOngoing(true)
    a.singleOrNull()?.let { n.setSubText(it.value.titulo) }
    return n.build()
  }

  private fun quizasParar() {
    if (envios.isEmpty() && cola.isNotEmpty()) return atender(cola.removeFirst(), true)
    if (envios.isEmpty() && dejando) return stopSelf()
    val v = vuelta
    if (v != null) {
      if (envios.isNotEmpty() || System.currentTimeMillis() < hasta) return
      vuelta = null
      return pasar(v.url, v.clave, v.antes)
    }
    if (envios.isEmpty() && System.currentTimeMillis() >= hasta && antes.values.none { it.estado == "busy" || it.estado == "waiting" }) stopSelf()
  }

  private fun necesita(id: String, s: Sesion, callada: Boolean = false) {
    if (s.pregunta.isEmpty()) sinBotones.add(id) else sinBotones.remove(id)
    avisar(id, "Claude te necesita", s, s.texto, true, aLaPregunta(id, s), callada)
  }

  private fun avisar(id: String, titulo: String, s: Sesion, resumen: String = "", abierto: Boolean = true, acciones: List<NotificationCompat.Action> = emptyList(), callada: Boolean = false) {
    // Con ese chat a la vista ya se está viendo.
    val p = ActivityManager.RunningAppProcessInfo().also { ActivityManager.getMyMemoryState(it) }
    if (p.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND && viendo == id) return
    val n = armar(canal(), titulo, resumen.ifEmpty { s.titulo }).setAutoCancel(true).setSilent(callada).setContentIntent(alChat(id.hashCode(), if (abierto) id else "", s))
    // Con resumen, el nombre del chat pasa al encabezado; al desplegarla se lee completo.
    if (resumen.isNotEmpty()) n.setSubText(s.titulo).setStyle(NotificationCompat.BigTextStyle().bigText(resumen))
    acciones.forEach { n.addAction(it) }
    getSystemService(NotificationManager::class.java).notify(id, 1, n.build())
  }

  // ---------- Contestar desde la notificación ----------

  /** Lleva todo lo necesario para conectarse, porque al tocarla el servicio ya puede estar cerrado. */
  private fun alContestar(id: String, s: Sesion, v: String): PendingIntent {
    val lista = JSONArray().put(s.datos)
    val n = ByteArray(12).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
    val i = Intent(this, Avisos::class.java).setAction("$v:$id").putExtra("url", url).putExtra("clave", clave.joinToString("") { "%02x".format(it) })
      .putExtra("lista", lista.toString()).putExtra("id", id).putExtra("v", v).putExtra("n", n)
    // Android escribe el texto en el Intent: solo ese puede ser modificable.
    val cambia = if (v != "texto") PendingIntent.FLAG_IMMUTABLE else if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
    return PendingIntent.getForegroundService(this, 0, i, cambia or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /** Con el celular bloqueado, Android pide desbloquearlo antes de contestar. */
  private fun accion(id: String, s: Sesion, rotulo: String, v: String): NotificationCompat.Action =
    NotificationCompat.Action.Builder(0, rotulo, alContestar(id, s, v)).setAuthenticationRequired(true).build()

  private fun accionResponder(id: String, s: Sesion): NotificationCompat.Action =
    NotificationCompat.Action.Builder(0, "Responder", alContestar(id, s, "texto")).setAuthenticationRequired(true)
      .addRemoteInput(RemoteInput.Builder("texto").setLabel(if (s.opciones.isEmpty() || s.sino) "Mensaje para Claude" else "Número de la opción, u otra respuesta").build()).build()

  private fun siONo(id: String, s: Sesion) = listOf(accion(id, s, "Sí", "si"), accion(id, s, "No", "no"))

  /** Botones para la pregunta que está en pantalla; ninguno si es algo más complejo. */
  private fun aLaPregunta(id: String, s: Sesion): List<NotificationCompat.Action> =
    (if (s.sino) siONo(id, s) else emptyList()) + (if (s.otra || (s.opciones.isNotEmpty() && !s.sino)) listOf(accionResponder(id, s)) else emptyList())

  private fun alTerminar(id: String, s: Sesion): List<NotificationCompat.Action> =
    if (!s.responde) emptyList() else (if (s.cierre == "sino") siONo(id, s) else emptyList()) + accionResponder(id, s)

  private fun responder(i: Intent) {
    val id = i.getStringExtra("id")!!
    val n = i.getStringExtra("n")!!
    val v = i.getStringExtra("v")!!
    val s = leer(i.getStringExtra("lista")!!)[id]!!
    val datos = JSONObject().put("n", n).put("id", id)
    val dicho: String
    if (v == "texto") {
      dicho = RemoteInput.getResultsFromIntent(i)?.getCharSequence("texto")?.toString()?.trim() ?: ""
      if (dicho.isEmpty()) return quizasParar()
      datos.put("s", dicho)
    } else {
      dicho = if (v == "si") "Sí" else "No"
      // Sin cuadro en pantalla (terminó preguntando), se le escribe.
      if (s.pregunta.isEmpty()) datos.put("s", dicho) else datos.put("v", v)
    }
    if (s.pregunta.isNotEmpty()) datos.put("p", s.pregunta)
    val e = Envio(id, s, datos.toString(), dicho)
    envios[n] = e
    enCamino = envios.size + cola.size
    estado(e, "Enviando…", ENVIAR_MS + 10_000)
    mandar(e)
    mano.postDelayed({ confirmar(n, SIN_CONEXION) }, ENVIAR_MS)
  }

  /** Si no hay conexión todavía, sale apenas la haya. */
  private fun mandar(e: Envio) {
    val k = llaveLista ?: return
    val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, k, GCMParameterSpec(128, iv))
    c.updateAAD("cel".toByteArray())
    ws?.send((iv + c.doFinal(e.datos.toByteArray())).toByteString())
  }

  private fun confirmar(n: String, error: String) {
    val e = envios.remove(n) ?: return
    enCamino = envios.size + cola.size
    // Si mientras tanto Claude ya preguntó otra cosa, ese aviso se queda.
    val otra = antes[e.id]?.let { it.estado == "waiting" && it.pregunta != e.s.pregunta } == true
    if (error.isEmpty()) {
      hasta = System.currentTimeMillis() + 6000
      mano.postDelayed({ quizasParar() }, 6500)
      if (!otra) estado(e, "Enviado", 3000)
      if (cola.isNotEmpty() || dejando) quizasParar()
      return
    }
    // Lo escrito no se pierde: queda a la vista y se puede volver a intentar.
    val acciones = if (e.s.pregunta.isEmpty()) alTerminar(e.id, e.s) else if (error == SIN_CONEXION) aLaPregunta(e.id, e.s) else emptyList()
    if (!otra) avisar(e.id, "No se envió: $error", e.s, if (e.s.pregunta.isEmpty()) e.dicho else e.s.texto, true, acciones)
    quizasParar()
  }

  /** Reemplaza el aviso contestado (si no, Android deja el campo girando) y se quita solo. */
  private fun estado(e: Envio, titulo: String, ms: Long) {
    val n = armar(canal(), titulo, e.dicho).setSubText(e.s.titulo).setContentIntent(alChat(e.id.hashCode(), e.id, e.s)).setSilent(true).setTimeoutAfter(ms).build()
    getSystemService(NotificationManager::class.java).notify(e.id, 1, n)
  }

  private fun canal() = if (callados(this)) "avisos-callados" else "avisos"

  private fun armar(canal: String, titulo: String, texto: String): NotificationCompat.Builder {
    return NotificationCompat.Builder(this, canal)
      .setSmallIcon(R.drawable.mando_aviso)
      .setContentTitle(titulo)
      .setContentText(texto)
      .setPriority(if (canal == "trabajando") NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
      .setContentIntent(tocar(0) {})
  }

  /** Abre ese chat; si se cerró (id vacío), su carpeta. */
  private fun alChat(n: Int, id: String, s: Sesion) = tocar(n) {
    it.putExtra("mandoRuta", s.ruta).putExtra("mandoTitulo", s.titulo).putExtra("mandoChat", id).putExtra("mandoPc", url)
  }

  /** Con un número distinto por chat: si no, Android le pondría a todas el destino de la última. */
  private fun tocar(n: Int, datos: (Intent) -> Unit): PendingIntent =
    PendingIntent.getActivity(this, n, packageManager.getLaunchIntentForPackage(packageName)!!.also(datos), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}
