package dev.rnyomi.mihon

import android.app.Application
import android.content.Context
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import kotlinx.serialization.json.Json
import kotlinx.serialization.protobuf.ProtoBuf
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.TypeReference
import java.lang.reflect.Type

/**
 * The services extensions look up through Injekt (the same set Mihon exposes, minus XML).
 *
 * Registered with explicit class keys: Injekt's reified helpers read the generic superclass
 * of an anonymous class, which R8 strips in release builds ("TypeReference constructed
 * without actual type information"). Extensions look services up by the plain class, which
 * equals these keys.
 */
object HostServices {
  private class ClassRef<T>(override val type: Type) : TypeReference<T>

  @Volatile private var installed = false
  lateinit var network: NetworkHelper
    private set

  @Synchronized
  fun install(app: Application) {
    if (installed) return
    network = NetworkHelper(app)
    val json = Json {
      ignoreUnknownKeys = true
      explicitNulls = false
    }
    Injekt.addSingleton(ClassRef<Application>(Application::class.java), app)
    Injekt.addSingleton(ClassRef<Context>(Context::class.java), app)
    Injekt.addSingleton(ClassRef<NetworkHelper>(NetworkHelper::class.java), network)
    Injekt.addSingleton(ClassRef<Json>(Json::class.java), json)
    Injekt.addSingleton(ClassRef<ProtoBuf>(ProtoBuf::class.java), ProtoBuf)
    Injekt.addSingletonFactory(ClassRef<JavaScriptEngine>(JavaScriptEngine::class.java)) { JavaScriptEngine(app) }
    installed = true
  }
}
