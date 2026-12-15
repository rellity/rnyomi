package dev.rnyomi.mihon

import android.content.Context
import androidx.preference.EditTextPreference
import androidx.preference.ListPreference
import androidx.preference.MultiSelectListPreference
import androidx.preference.Preference
import androidx.preference.PreferenceGroup
import androidx.preference.PreferenceManager
import androidx.preference.PreferenceScreen
import androidx.preference.TwoStatePreference
import eu.kanade.tachiyomi.source.ConfigurableSource
import eu.kanade.tachiyomi.source.preferenceKey

/**
 * MHN-07: an extension's settings. Builds its preference screen the way Mihon's
 * settings page does (a PreferenceManager on the source's "source_<id>"
 * SharedPreferences, then ConfigurableSource.setupPreferenceScreen) and describes
 * the switches, lists, multi-select lists and text fields in it as plain maps.
 * A change goes through the preference's change listener first, as in Mihon,
 * and is only saved if the extension accepts it.
 */
internal object SourcePreferences {

  fun describe(context: Context, id: String): List<Map<String, Any?>> {
    val source = configurable(id) ?: return emptyList()
    return flatten(build(context, source)).mapNotNull(::describe)
  }

  /** Returns false when the extension's change listener refused the value. */
  fun set(context: Context, id: String, key: String, value: Any?): Boolean {
    val source = configurable(id) ?: throw MihonException("UNSUPPORTED", "this source has no settings")
    val pref = build(context, source).findPreference<Preference>(key) ?: throw MihonException("NOT_FOUND", "setting $key")
    val v: Any = when (pref) {
      is TwoStatePreference -> value as? Boolean ?: false
      is MultiSelectListPreference -> (value as? List<*>)?.map { it.toString() }?.toSet() ?: emptySet<String>()
      is ListPreference -> value?.toString() ?: ""
      is EditTextPreference -> value?.toString() ?: ""
      else -> throw MihonException("UNSUPPORTED", "setting $key is not editable")
    }
    if (!pref.callChangeListener(v)) return false
    @Suppress("UNCHECKED_CAST")
    when (pref) {
      is TwoStatePreference -> pref.isChecked = v as Boolean
      is MultiSelectListPreference -> pref.values = v as Set<String>
      is ListPreference -> pref.value = v as String
      is EditTextPreference -> pref.text = v as String
    }
    return true
  }

  private fun configurable(id: String): ConfigurableSource? = ExtensionStore.source(id.toLong()) as? ConfigurableSource

  @Suppress("RestrictedApi") // Mihon builds the screen outside a fragment the same way.
  private fun build(context: Context, source: ConfigurableSource): PreferenceScreen {
    val manager = PreferenceManager(context)
    manager.sharedPreferencesName = source.preferenceKey()
    val screen = manager.createPreferenceScreen(context)
    source.setupPreferenceScreen(screen)
    return screen
  }

  private fun flatten(group: PreferenceGroup): List<Preference> =
    (0 until group.preferenceCount).flatMap { i ->
      when (val p = group.getPreference(i)) {
        is PreferenceGroup -> if (p.isVisible) flatten(p) else emptyList()
        else -> listOf(p)
      }
    }

  private fun describe(p: Preference): Map<String, Any?>? {
    val key = p.key ?: return null
    if (!p.isVisible) return null
    val base = mapOf(
      "key" to key,
      "title" to (p.title?.toString() ?: key),
      "summary" to summary(p),
      "enabled" to p.isEnabled,
    )
    return when (p) {
      is TwoStatePreference -> base + mapOf("type" to "switch", "value" to p.isChecked)
      is MultiSelectListPreference -> base + mapOf("type" to "multi", "options" to options(p.entries, p.entryValues), "value" to p.values.toList())
      is ListPreference -> base + mapOf("type" to "list", "options" to options(p.entries, p.entryValues), "value" to (p.value ?: ""))
      is EditTextPreference -> base + mapOf("type" to "text", "value" to (p.text ?: ""))
      else -> null
    }
  }

  private fun summary(p: Preference): String? =
    try {
      p.summary?.toString()?.takeIf { it.isNotBlank() }
    } catch (_: Exception) {
      null // a SummaryProvider that needs a fragment
    }

  private fun options(entries: Array<CharSequence>?, values: Array<CharSequence>?): List<Map<String, String>> {
    val v = values ?: return emptyList()
    return v.indices.map { i -> mapOf("value" to v[i].toString(), "label" to (entries?.getOrNull(i)?.toString() ?: v[i].toString())) }
  }
}
