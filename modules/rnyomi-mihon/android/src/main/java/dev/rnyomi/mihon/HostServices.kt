package dev.rnyomi.mihon

import android.app.Application
import android.content.Context
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import kotlinx.serialization.json.Json
import kotlinx.serialization.protobuf.ProtoBuf
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.addSingleton
import uy.kohesive.injekt.api.addSingletonFactory

/** The services extensions look up through Injekt (the same set Mihon exposes, minus XML). */
object HostServices {
  @Volatile private var installed = false
  lateinit var network: NetworkHelper
    private set

  @Synchronized
  fun install(app: Application) {
    if (installed) return
    network = NetworkHelper(app)
    Injekt.addSingleton<Application>(app)
    Injekt.addSingleton<Context>(app)
    Injekt.addSingleton<NetworkHelper>(network)
    Injekt.addSingletonFactory<JavaScriptEngine> { JavaScriptEngine(app) }
    Injekt.addSingletonFactory<Json> {
      Json {
        ignoreUnknownKeys = true
        explicitNulls = false
      }
    }
    Injekt.addSingletonFactory<ProtoBuf> { ProtoBuf }
    installed = true
  }
}
