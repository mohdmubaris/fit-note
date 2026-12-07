# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ── Fit Note ──
# Capacitor finds plugins and their methods by reflection
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }
-keepclassmembers class * { @com.getcapacitor.PluginMethod public <methods>; }
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
# our own native parts (FitWidgets / FitHealth plugins, widgets, tiles, receivers) are referenced from the manifest / JS
-keep class com.fitnote.app.** { *; }
# Cordova plugin bridge used by Capacitor
-keep class org.apache.cordova.** { *; }
# remove debug / verbose logging from release builds
-assumenosideeffects class android.util.Log {
    public static *** d(...);
    public static *** v(...);
}

# Capacitor plugins (registered by class name from capacitor.plugins.json)
-keep class com.capacitorjs.plugins.** { *; }
-keep class getcapacitor.community.** { *; }
-keep class com.getcapacitor.community.** { *; }

# Health Connect: FitHealthPlugin builds these records / metadata by reflection (constructor and
# factory names must survive R8), and calls Kotlin suspend functions from Java
-keep class androidx.health.connect.client.records.ExerciseSessionRecord { *; }
-keep class androidx.health.connect.client.records.ActiveCaloriesBurnedRecord { *; }
-keep class androidx.health.connect.client.records.ExerciseRouteResult { *; }
-keep class androidx.health.connect.client.records.metadata.Metadata { *; }
-keep class androidx.health.connect.client.records.metadata.Metadata$Companion { *; }
-keep class kotlin.ResultKt { *; }
-keep class kotlin.coroutines.intrinsics.IntrinsicsKt { *; }

# Credential Manager (Google sign-in): providers are found by class name
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
