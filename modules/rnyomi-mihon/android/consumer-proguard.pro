# Types extensions implement, extend or construct
-keep class eu.kanade.tachiyomi.source.Source { public protected *; }
-keep class eu.kanade.tachiyomi.source.Source$DefaultImpls { public protected *; }
-keep class eu.kanade.tachiyomi.source.CatalogueSource { public protected *; }
-keep class eu.kanade.tachiyomi.source.CatalogueSource$DefaultImpls { public protected *; }
-keep class eu.kanade.tachiyomi.source.ConfigurableSource { public protected *; }
-keep class eu.kanade.tachiyomi.source.ResolvableSource { public protected *; }
-keep class eu.kanade.tachiyomi.source.ResolvableSource$Resource* { public protected *; }
-keep class eu.kanade.tachiyomi.source.SourceFactory { public protected *; }
-keep class eu.kanade.tachiyomi.source.UnmeteredSource { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.Filter { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.Filter$* { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.FilterList { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.MangasPage { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.Page { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SChapter { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SChapter$Companion { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SChapter$ContentAccess* { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SChapter$Thumbnail { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SChapter$Stats { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$Companion { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$ContentRating { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$ReadingMode { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$Rating { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$ExternalLink { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$ExtraInfo { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$Tracker { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SManga$Stats { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.SMangaUpdate { public protected *; }
-keep class eu.kanade.tachiyomi.source.model.UpdateStrategy { public protected *; }
-keep class eu.kanade.tachiyomi.source.online.HttpSource { public protected *; }
-keep class eu.kanade.tachiyomi.source.online.ParsedHttpSource { public protected *; }

# Final classes and top-level functions extensions only call into
-keep,allowoptimization class eu.kanade.tachiyomi.AppInfo { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.network.HttpException { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.network.JavaScriptEngine { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.network.NetworkHelper { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.network.OkHttpExtensionsKt { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.network.RequestsKt { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.network.interceptor.RateLimitInterceptorKt { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.network.interceptor.SpecificHostRateLimitInterceptorKt { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.util.ImageDecoder { public protected *; }
-keep,allowoptimization class eu.kanade.tachiyomi.util.JsoupExtensionsKt { public protected *; }

# ---- rnyomi additions -------------------------------------------------------
# Vendored from mihonapp/mihon (Apache-2.0) above this line; the rest is rnyomi's.
# Extensions are compiled against these libraries (compileOnly) and link to the
# app's copies by name, so none of them may be renamed or stripped.
-keep class kotlin.** { *; }
-keep class kotlinx.coroutines.** { *; }
-keep class kotlinx.serialization.** { *; }
-keep class okhttp3.** { *; }
-keep class okio.** { *; }
-keep class org.jsoup.** { *; }
-keep class uy.kohesive.injekt.** { *; }
-keep class rx.** { *; }
-keep class androidx.preference.** { *; }
-keep class app.cash.quickjs.** { *; }
-keep class com.squareup.zstd.** { *; }
-keep class eu.kanade.tachiyomi.** { *; }
-keep class tachiyomi.core.** { *; }
-keep class mihon.core.** { *; }
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn org.jspecify.**

# Injekt reads type arguments from the generic superclass of anonymous
# FullTypeReference subclasses (injectLazy/get in the vendored source API and
# in extensions). Keep those classes and their Signature attributes.
-keepattributes Signature,InnerClasses,EnclosingMethod,*Annotation*
-keep class * extends uy.kohesive.injekt.api.FullTypeReference { *; }
-keep class dev.rnyomi.mihon.** { *; }
