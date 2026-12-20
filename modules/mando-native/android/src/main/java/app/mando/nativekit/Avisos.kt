package app.mando.nativekit

import android.app.ActivityManager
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

/** Vive solo mientras Claude trabaja: escucha al PC por el relé y avisa cuando termina o necesita algo. */
class Avisos : Service() {
  companion object {
    private const val FIJA = 4701
    private const val MAX_MS = 5 * 60 * 60_000L
    @Volatile private var vivo = false
    /** Chat que está en pantalla: de ese no hace falta avisar. */
    @Volatile var viendo = ""

    fun empezar(ctx: Context, url: String, clave: String, lista: String) {
      if (vivo) return
      ctx.startForegroundService(Intent(ctx, Avisos::class.java).putExtra("url", url).putExtra("clave", clave).putExtra("lista", lista))
    }

    fun parar(ctx: Context) {
      ctx.stopService(Intent(ctx, Avisos::class.java))
    }
  }

  private class Sesion(val titulo: String, val estado: String)

  private val mano = Handler(Looper.getMainLooper())
  private val http = OkHttpClient.Builder().pingInterval(50, TimeUnit.SECONDS).build()
  private var ws: WebSocket? = null
  private var despierto: PowerManager.WakeLock? = null
  private var url = ""
  private var clave = ByteArray(0)
  private var antes = mapOf<String, Sesion>()
  private var espera = 1000L

  override fun onBind(i: Intent?): IBinder? = null

  override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
    val nm = getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel("trabajando", "Claude trabajando", NotificationManager.IMPORTANCE_LOW))
    nm.createNotificationChannel(NotificationChannel("avisos", "Claude terminó o te necesita", NotificationManager.IMPORTANCE_HIGH))
    val n = armar("trabajando", "Claude está trabajando", "Te aviso cuando termine").setOngoing(true).build()
    if (Build.VERSION.SDK_INT >= 29) startForeground(FIJA, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(FIJA, n)
    if (i == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    if (vivo) return START_REDELIVER_INTENT
    vivo = true
    url = i.getStringExtra("url")!!
    clave = i.getStringExtra("clave")!!.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    antes = leer(i.getStringExtra("lista")!!)
    despierto = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mando:avisos").apply { acquire(MAX_MS) }
    mano.postDelayed({ stopSelf() }, MAX_MS)
    conectar()
    return START_REDELIVER_INTENT
  }

  // Android limita las horas de este tipo de servicio.
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    vivo = false
    mano.removeCallbacksAndMessages(null)
    ws?.cancel()
    ws = null
    http.dispatcher.executorService.shutdown()
    despierto?.let { if (it.isHeld) it.release() }
    super.onDestroy()
  }

  private fun leer(txt: String): Map<String, Sesion> {
    val a = JSONArray(txt)
    return (0 until a.length()).associate { k -> a.getJSONObject(k).let { it.getString("id") to Sesion(it.getString("titulo"), it.getString("estado")) } }
  }

  private fun conectar() {
    var mia = ByteArray(0)
    var llave: SecretKeySpec? = null
    ws = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
      override fun onMessage(webSocket: WebSocket, text: String) {
        llave = null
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
          llave = SecretKeySpec(h.copyOf(32), "AES")
          return
        }
        try {
          val c = Cipher.getInstance("AES/GCM/NoPadding")
          c.init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, b, 0, 12))
          val ahora = leer(String(c.doFinal(b, 12, b.size - 12), Charsets.UTF_8))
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
      mano.postDelayed({ conectar() }, espera)
      espera = minOf(espera * 2, 60_000L)
    }
  }

  private fun comparar(ahora: Map<String, Sesion>) {
    for ((id, a) in antes) {
      val b = ahora[id]
      if (b?.estado == "waiting" && a.estado != "waiting") avisar(id, "Claude te necesita", b.titulo)
      else if (a.estado == "busy" && b?.estado != "busy") avisar(id, if (b == null) "La conversación se cerró" else "Claude terminó", (b ?: a).titulo)
    }
    antes = ahora
    if (ahora.values.none { it.estado == "busy" || it.estado == "waiting" }) stopSelf()
  }

  private fun avisar(id: String, titulo: String, texto: String) {
    // Con ese chat a la vista ya se está viendo.
    val p = ActivityManager.RunningAppProcessInfo().also { ActivityManager.getMyMemoryState(it) }
    if (p.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND && viendo == id) return
    getSystemService(NotificationManager::class.java).notify(id, 1, armar("avisos", titulo, texto).setAutoCancel(true).build())
  }

  private fun armar(canal: String, titulo: String, texto: String): NotificationCompat.Builder {
    val abrir = packageManager.getLaunchIntentForPackage(packageName)!!
    return NotificationCompat.Builder(this, canal)
      .setSmallIcon(R.drawable.mando_aviso)
      .setContentTitle(titulo)
      .setContentText(texto)
      .setPriority(if (canal == "avisos") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_LOW)
      .setContentIntent(PendingIntent.getActivity(this, 0, abrir, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
  }
}
