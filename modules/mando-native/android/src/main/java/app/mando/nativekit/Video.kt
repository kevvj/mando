package app.mando.nativekit

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/** Recorta un video o le quita el sonido copiando sus datos tal cual: rápido y sin perder calidad. */
object Video {
  /** Tiempos en microsegundos; a = 0: hasta el final. Empieza en el cuadro completo anterior a «de», porque los demás dependen de él. */
  fun recortar(origen: String, destino: String, de: Long, a: Long, callado: Boolean) {
    val ex = MediaExtractor()
    var mx: MediaMuxer? = null
    var bien = false
    try {
      ex.setDataSource(origen)
      val m = MediaMuxer(destino, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      mx = m
      val pistas = HashMap<Int, Int>()
      var video = -1
      var cabe = 1024 * 1024
      for (i in 0 until ex.trackCount) {
        val f = ex.getTrackFormat(i)
        val tipo = f.getString(MediaFormat.KEY_MIME) ?: continue
        val esVideo = tipo.startsWith("video/") && video < 0
        if (!esVideo && (callado || !tipo.startsWith("audio/"))) continue
        pistas[i] = m.addTrack(f)
        if (esVideo) video = i
        if (f.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) cabe = maxOf(cabe, f.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE))
        ex.selectTrack(i)
      }
      if (video < 0) throw IllegalStateException("Sin video")
      val r = MediaMetadataRetriever()
      try {
        r.setDataSource(origen)
        m.setOrientationHint(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0)
      } finally {
        r.release()
      }
      // Dónde empieza de verdad: el sonido de antes de ese cuadro no va.
      for (i in pistas.keys) if (i != video) ex.unselectTrack(i)
      ex.seekTo(de, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      val cero = maxOf(0L, ex.sampleTime)
      for (i in pistas.keys) if (i != video) ex.selectTrack(i)
      ex.seekTo(cero, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      val fin = if (a > 0) a else Long.MAX_VALUE
      val listas = HashSet<Int>()
      val buf = ByteBuffer.allocate(maxOf(cabe, 4 * 1024 * 1024))
      val info = MediaCodec.BufferInfo()
      m.start()
      while (listas.size < pistas.size) {
        val i = ex.sampleTrackIndex
        if (i < 0) break
        val t = ex.sampleTime
        if (t > fin) {
          // Del video entra uno más: los cuadros intermedios que faltan pueden apoyarse en él.
          val ultimo = i == video && i !in listas
          listas.add(i)
          if (!ultimo) {
            ex.advance()
            continue
          }
        }
        if (t >= cero) {
          val n = ex.readSampleData(buf, 0)
          if (n < 0) break
          info.set(0, n, t - cero, if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
          m.writeSampleData(pistas[i]!!, buf, info)
        }
        ex.advance()
      }
      m.stop()
      bien = true
    } finally {
      try { mx?.release() } catch (_: Exception) {}
      ex.release()
      if (!bien) File(destino).delete()
    }
  }
}
