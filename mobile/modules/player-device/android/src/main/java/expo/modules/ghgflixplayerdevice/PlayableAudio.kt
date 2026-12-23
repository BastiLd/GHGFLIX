package expo.modules.ghgflixplayerdevice

import android.content.Context
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.MediaCodecList
import android.os.Build
import android.provider.Settings

/**
 * Which audio formats make a sound on this device?
 *
 * ExoPlayer skips an audio track it cannot decode WITHOUT reporting an error: the film
 * runs, but silently. Many phones have no decoder for AC-3, DTS or MP2 (TV recordings),
 * so the app asks first and has the server convert the sound if necessary.
 *
 * A TV may instead pass the sound on to a receiver. The rules below follow ExoPlayer's
 * own (AudioCapabilities), otherwise both would come to different conclusions.
 */
internal object PlayableAudio {
  private val encodings = mapOf(
    "audio/ac3" to AudioFormat.ENCODING_AC3,
    "audio/eac3" to AudioFormat.ENCODING_E_AC3,
    "audio/vnd.dts" to AudioFormat.ENCODING_DTS,
    "audio/true-hd" to AudioFormat.ENCODING_DOLBY_TRUEHD
  )

  fun filter(context: Context, types: List<String>): List<String> {
    val decoders = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
      .filterNot { it.isEncoder }
      .flatMap { it.supportedTypes.asList() }
      .map { it.lowercase() }
      .toSet()
    return types.filter { type -> type.lowercase() in decoders || encodings[type.lowercase()]?.let { passedOn(context, it) } == true }
  }

  private fun passedOn(context: Context, encoding: Int): Boolean {
    // On phones "direct playback" means battery-saving offload, not a receiver.
    if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) return false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val format = AudioFormat.Builder().setEncoding(encoding).setSampleRate(48_000)
        .setChannelMask(AudioFormat.CHANNEL_OUT_5POINT1).build()
      val media = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build()
      @Suppress("DEPRECATION")
      if (AudioTrack.isDirectPlaybackSupported(format, media)) return true
    }
    // Older TVs announce what the HDMI device understands; Fire TV has a setting for it.
    val hdmi = context.registerReceiver(null, IntentFilter(AudioManager.ACTION_HDMI_AUDIO_PLUG))
    if (hdmi?.getIntExtra(AudioManager.EXTRA_AUDIO_PLUG_STATE, 0) == 1 &&
      hdmi.getIntArrayExtra(AudioManager.EXTRA_ENCODINGS)?.contains(encoding) == true
    ) return true
    return encoding != AudioFormat.ENCODING_DOLBY_TRUEHD &&
      Settings.Global.getInt(context.contentResolver, "external_surround_sound_enabled", 0) == 1
  }
}
