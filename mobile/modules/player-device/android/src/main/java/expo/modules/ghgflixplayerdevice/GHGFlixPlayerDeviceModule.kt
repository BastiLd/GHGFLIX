package expo.modules.ghgflixplayerdevice

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.graphics.Typeface
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import com.facebook.react.common.assets.ReactFontManager
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface

/** Wi-Fi, network cable and hotspot. Not the mobile network, nobody's server is in there. */
private val homeNetwork = Regex("^(eth|en|usb|rndis|wlan|swlan|ap|br)")

/** Small device functions the player needs. Every one of them is optional for the
 * JavaScript side: an older app without them keeps working, just with less. */
class GHGFlixPlayerDeviceModule : Module() {
  private var orientationBefore: Int? = null

  /* Headphones pulled out or a Bluetooth headset gone: Android then switches to the
   * loudspeaker and expects the app to pause. expo-video does not do that. */
  private val unplugged = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = sendEvent("onUnplugged")
  }
  private var listening = false

  private fun listen(on: Boolean) {
    val context = appContext.reactContext?.applicationContext ?: return
    if (on == listening) return
    listening = on
    if (on) context.registerReceiver(unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
    else context.unregisterReceiver(unplugged)
  }

  override fun definition() = ModuleDefinition {
    Name("GHGFlixPlayerDevice")

    Events("onUnplugged")
    OnStartObserving("onUnplugged") { listen(true) }
    OnStopObserving("onUnplugged") { listen(false) }
    OnDestroy { listen(false) }

    /** The audio types (e.g. "audio/ac3") out of `types` that this device can play. */
    AsyncFunction("getPlayableAudioAsync") { types: List<String> ->
      PlayableAudio.filter(appContext.reactContext ?: error("No context"), types)
    }

    /* Read the window or last system brightness without assuming that the optional
     * screen_auto_brightness_adj setting exists (Expo SDK 54's reader assumes it).
     * No global setting is written and no permission is requested. */
    AsyncFunction("getBrightnessAsync") {
      val activity = appContext.currentActivity ?: error("No foreground activity")
      val windowValue = activity.window.attributes.screenBrightness
      if (windowValue >= 0f) windowValue.coerceIn(0f, 1f)
      else (Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 102) / 255f).coerceIn(0f, 1f)
    }.runOnQueue(Queues.MAIN)

    /** [{ name, path, index }] — reads font files, therefore not on the main thread. */
    AsyncFunction("getFontsAsync") { InstalledFonts.list() }

    /* addCustomFont instead of expo-font: that one registers the regular face only,
     * so bold text (the subtitle default) silently fell back to the system font. */
    AsyncFunction("loadFontAsync") { name: String, path: String, index: Int ->
      val typeface = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Typeface.Builder(File(path)).setTtcIndex(index).build()
        else Typeface.createFromFile(path)
      ReactFontManager.getInstance().addCustomFont(name, typeface ?: error("Font cannot be read"))
    }.runOnQueue(Queues.MAIN)

    /** Own IPv4 addresses at home. expo-network only knows Wi-Fi: a TV on a network cable
     * could not tell in which network to look for the server. */
    AsyncFunction("getLocalAddressesAsync") {
      NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
        .filter { it.isUp && homeNetwork.containsMatchIn(it.name) }
        .flatMap { it.inetAddresses.toList() }
        .filter { it is Inet4Address && it.isSiteLocalAddress }
        .mapNotNull { it.hostAddress }
    }

    /** React Native opens the keyboard on focus() only in touch mode. With a remote control
     * the text field showed a cursor and nothing else until OK was pressed a second time. */
    AsyncFunction("showKeyboardAsync") {
      (appContext.currentActivity?.currentFocus as? EditText)?.let { field ->
        (field.context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(field, 0)
      } ?: false
    }.runOnQueue(Queues.MAIN)

    /** Full screen while playing; landscape on request, whatever the rotation lock says. */
    AsyncFunction("setPlayerWindowAsync") { active: Boolean, landscape: Boolean ->
      val activity = appContext.currentActivity ?: return@AsyncFunction
      if (active && landscape) {
        if (orientationBefore == null) orientationBefore = activity.requestedOrientation
        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      } else {
        orientationBefore?.let { activity.requestedOrientation = it }
        orientationBefore = null
      }
      systemBars(activity, visible = !active)
    }.runOnQueue(Queues.MAIN)
  }

  private fun systemBars(activity: Activity, visible: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val controller = activity.window.insetsController ?: return
      if (visible) controller.show(WindowInsets.Type.systemBars())
      else {
        controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsets.Type.systemBars())
      }
    } else {
      @Suppress("DEPRECATION")
      activity.window.decorView.systemUiVisibility = if (visible) View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        else View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
          View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }
  }
}
