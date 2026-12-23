package expo.modules.ghgflixplayerdevice

import android.graphics.fonts.SystemFonts
import android.os.Build
import java.io.File
import java.io.RandomAccessFile
import java.nio.charset.Charset

/**
 * Fonts installed on this device that can display German text: one upright face
 * per family, closest to normal weight. Android offers no public list of family
 * names, so the name is read from the font file itself ("name" table).
 */
internal object InstalledFonts {
  private val folders = listOf("/system/fonts", "/product/fonts", "/system_ext/fonts", "/vendor/fonts", "/data/fonts/files")
  private val pictures = Regex("emoji|symbol|icon|barcode|clock|dingbat", RegexOption.IGNORE_CASE)
  private const val LATIN = 0b11L // Basic Latin + Latin-1 Supplement (ä ö ü ß)

  private data class Face(val family: String, val weight: Int, val italic: Boolean, val latin: Boolean)
  private data class Choice(val path: String, val index: Int, val distance: Int)

  fun list(): List<Map<String, Any>> {
    val best = HashMap<String, Choice>()
    for (file in files()) {
      val faces = try { read(file) } catch (_: Exception) { continue }
      faces.forEachIndexed { index, face ->
        if (face == null || !face.latin || face.italic || pictures.containsMatchIn(face.family)) return@forEachIndexed
        val distance = kotlin.math.abs(face.weight - 400)
        val known = best[face.family]
        if (known == null || distance < known.distance) best[face.family] = Choice(file.path, index, distance)
      }
    }
    return best.entries.sortedBy { it.key.lowercase() }.map { mapOf("name" to it.key, "path" to it.value.path, "index" to it.value.index) }
  }

  private fun files(): Set<File> {
    val found = LinkedHashSet<File>()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      try { SystemFonts.getAvailableFonts().forEach { font -> font.file?.let { found.add(it) } } } catch (_: Throwable) {}
    }
    for (folder in folders) {
      try { File(folder).walkTopDown().maxDepth(3).forEach { if (it.isFile) found.add(it) } } catch (_: Throwable) {}
    }
    return found.filterTo(LinkedHashSet()) { it.extension.lowercase() in setOf("ttf", "otf", "ttc") && it.canRead() }
  }

  /** Null entries keep the position inside a collection (.ttc) intact. */
  private fun read(file: File): List<Face?> = RandomAccessFile(file, "r").use { f ->
    f.seek(0)
    if (f.readInt() != 0x74746366) return@use listOf(face(f, 0)) // 'ttcf' = collection
    f.readInt()
    val count = f.readInt()
    if (count !in 1..64) return@use emptyList<Face?>()
    val offsets = List(count) { f.readInt().toLong() and 0xffffffffL }
    offsets.map { try { face(f, it) } catch (_: Exception) { null } }
  }

  private fun face(f: RandomAccessFile, start: Long): Face? {
    f.seek(start + 4)
    val tables = f.readUnsignedShort()
    if (tables !in 1..200) return null
    var name = 0L
    var os2 = 0L
    for (i in 0 until tables) {
      f.seek(start + 12 + i * 16L)
      val tag = f.readInt()
      f.readInt()
      val offset = f.readInt().toLong() and 0xffffffffL
      if (tag == 0x6e616d65) name = offset else if (tag == 0x4f532f32) os2 = offset // 'name', 'OS/2'
    }
    if (name == 0L || os2 == 0L) return null
    f.seek(os2 + 4)
    val weight = f.readUnsignedShort()
    f.seek(os2 + 42)
    val ranges = f.readInt().toLong() and 0xffffffffL
    f.seek(os2 + 62)
    val selection = f.readUnsignedShort()
    val family = family(f, name) ?: return null
    return Face(family, weight, selection and 0x201 != 0, ranges and LATIN == LATIN)
  }

  private fun family(f: RandomAccessFile, table: Long): String? {
    f.seek(table + 2)
    val count = f.readUnsignedShort()
    val strings = table + f.readUnsignedShort()
    var result: String? = null
    var rank = 0
    for (i in 0 until count.coerceAtMost(400)) {
      f.seek(table + 6 + i * 12L)
      val platform = f.readUnsignedShort()
      f.readUnsignedShort()
      val language = f.readUnsignedShort()
      val id = f.readUnsignedShort()
      val length = f.readUnsignedShort()
      val offset = f.readUnsignedShort()
      if ((id != 1 && id != 16) || length !in 1..256) continue
      // 16 = family without weight ("Roboto"), 1 = legacy ("Roboto Medium").
      val value = (if (id == 16) 4 else 0) + (if (platform == 3) 2 else 0) + (if (language == 0x409 || platform == 1) 1 else 0) + 1
      if (value <= rank) continue
      val bytes = ByteArray(length)
      f.seek(strings + offset)
      f.readFully(bytes)
      val text = String(bytes, if (platform == 1) Charsets.ISO_8859_1 else Charset.forName("UTF-16BE")).trim()
      if (text.isNotEmpty()) { result = text; rank = value }
    }
    return result
  }
}
