package dev.rnyomi.nativeext

/** Process-wide state shared by the module, the work service and the key handler. */
internal object Bridge {
  @Volatile
  var module: RnyomiNativeModule? = null

  @Volatile
  var volumeKeysEnabled: Boolean = false

  /** A share/VIEW link that arrived before JS subscribed (cold start). */
  @Volatile
  var pendingShare: String? = null

  fun emit(name: String, body: Map<String, Any?>) {
    module?.emit(name, body)
  }
}
