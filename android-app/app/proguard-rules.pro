# Keep rules strictly scoped to Retrofit, Gson, and Room
-keepattributes Signature, InnerClasses, EnclosingMethod
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations

# Retrofit HTTP service interfaces
-keepclassmembers,allowshrinking,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
-dontwarn retrofit2.**

# Gson DTO models serialized/deserialized via reflection
-keep class com.footballintelligence.app.data.remote.** {
    <fields>;
    <init>(...);
}
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}

# Room Entities, DAOs, and Database implementation
-keep class com.footballintelligence.app.data.local.*Entity {
    <fields>;
    <init>(...);
}
-keep interface com.footballintelligence.app.data.local.FootballDao { *; }
-keep class com.footballintelligence.app.data.local.FootballDatabase* { *; }
