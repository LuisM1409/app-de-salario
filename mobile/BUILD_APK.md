# Compilar el APK de Finanzas Mamá

Guía exacta para generar un APK **debug** de prueba o un APK **release** firmado desde `mobile/`.

---

## Compilación local exacta (PowerShell)

Ejecuta estos comandos en orden desde una terminal nueva. No requieren Android Studio abierto ni un emulador.

```powershell
# 1. JDK 17 y Android SDK: ajusta las rutas si están instalados en otra ubicación.
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:Path"

# 2. Dependencias, build web y sincronización con Android.
cd "C:\Users\Admin\Desktop\app de sueldo\mobile"
npm ci
npm run build
npx cap sync android

# 3. APK debug.
cd "C:\Users\Admin\Desktop\app de sueldo\mobile\android"
.\gradlew.bat clean assembleDebug

# 4. Resultado.
Write-Output "APK: C:\Users\Admin\Desktop\app de sueldo\mobile\android\app\build\outputs\apk\debug\app-debug.apk"
```

> Si `java -version` no muestra `17.x`, apunta `JAVA_HOME` a un JDK 17 real antes del paso 3. El APK queda en `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## 1. Requisitos

- **Node.js 18 o superior** y **npm**.
- **JDK 17**. Usa un JDK 17 LTS instalado por separado; el JDK 25 de una instalación reciente de Android Studio no es compatible con este proyecto.
- **Android SDK Platform 35**, **Android SDK Build-Tools 36.0.0** y **Android SDK Platform-Tools**.
- **Gradle 8.2.1** mediante el wrapper incluido (`gradlew` / `gradlew.bat`).
- Conexión a internet la primera vez para que Gradle descargue dependencias.

Verifica las herramientas en PowerShell:

```powershell
node --version
npm --version
java -version
$env:JAVA_HOME
$env:ANDROID_HOME
```

Si `java` no aparece, configura el JDK antes de compilar:

```powershell
# Ejemplo con un JDK 17. Ajusta la ruta si es distinta.
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:Path = "$env:JAVA_HOME\bin;$env:Path"

# Ejemplo de SDK de Android. Ajusta la ruta si tu SDK está en otro lugar.
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:Path"
```

> Si usas el `jbr` de Android Studio, verifica que sea JDK 17 antes de compilar. Si es una versión más nueva, apunta `JAVA_HOME` a un JDK 17 instalado por separado.

Comprueba que el SDK tenga la plataforma 35 y las Build-Tools 36.0.0:

```powershell
Get-ChildItem "$env:ANDROID_HOME\platforms"
Get-ChildItem "$env:ANDROID_HOME\build-tools"
```

---

La configuración Android está en `mobile/android/variables.gradle`:

```text
compileSdkVersion = 35
buildToolsVersion = 36.0.0
targetSdkVersion = 34
minSdkVersion = 22
```

> Gradle 8.2.1 puede advertir que fue probado hasta `compileSdk = 34`. El build con `compileSdk = 35` es válido en este proyecto.

## 2. Preparar el frontend y sincronizar Capacitor

Ejecuta todos los comandos desde la carpeta `mobile/`:

```powershell
cd "C:\Users\Admin\Desktop\app de sueldo\mobile"
npm ci
npm test
npm run build
npx cap sync android
```

`npm run build` genera `dist/` y `npx cap sync android` copia la aplicación web y los plugins al proyecto Android. También puedes usar el atajo equivalente:

```powershell
npm run cap:sync
```

> Después de cualquier cambio en `mobile/src/`, vuelve a ejecutar `npm run build` y `npx cap sync android` antes de compilar el APK.

---

## 3. Generar el APK debug

Desde PowerShell:

```powershell
cd "C:\Users\Admin\Desktop\app de sueldo\mobile\android"
.\gradlew.bat clean assembleDebug
```

En macOS/Linux:

```bash
cd mobile/android
./gradlew clean assembleDebug
```

El APK queda en:

```text
mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Este APK debug se firma automáticamente con la llave de depuración de Android y se puede instalar directamente en el teléfono.

Instálalo por USB con ADB:

```powershell
adb devices
adb install -r "C:\Users\Admin\Desktop\app de sueldo\mobile\android\app\build\outputs\apk\debug\app-debug.apk"
```

---

## 4. Generar un APK release firmado

### 4.1 Crear la llave una sola vez

Desde `mobile/android/`:

```powershell
keytool -genkeypair -v `
  -keystore finanzas-mama-release.keystore `
  -alias finanzasmama `
  -keyalg RSA -keysize 2048 -validity 10000
```

Guarda el archivo `.keystore`, el alias y las contraseñas en un lugar seguro. No subas la llave ni `keystore.properties` a Git.

### 4.2 Configurar la firma

Copia el ejemplo y edita los valores:

```powershell
Copy-Item keystore.properties.example keystore.properties
```

Contenido esperado de `mobile/android/keystore.properties`:

```properties
storeFile=finanzas-mama-release.keystore
storePassword=TU_CONTRASEÑA_DEL_KEYSTORE
keyAlias=finanzasmama
keyPassword=TU_CONTRASEÑA_DEL_ALIAS
```

El archivo `storeFile` se resuelve dentro de `mobile/android/`, por eso la llave debe quedar en esa carpeta.

### 4.3 Compilar

```powershell
cd "C:\Users\Admin\Desktop\app de sueldo\mobile\android"
.\gradlew.bat clean assembleRelease
```

En macOS/Linux:

```bash
cd mobile/android
./gradlew clean assembleRelease
```

Con `keystore.properties` configurado, el APK firmado queda en:

```text
mobile/android/app/build/outputs/apk/release/app-release.apk
```

Si **no** existe `mobile/android/keystore.properties`, el build termina igual, pero Gradle no puede firmar el APK y genera:

```text
mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk
```

Ese archivo **no se puede instalar** hasta firmarlo. No lo renombres a `app-release.apk` ni lo distribuyas como si estuviera firmado.

### 4.4 Firmar manualmente un release sin `keystore.properties`

Si ya generaste `app-release-unsigned.apk` y tienes la llave fuera del proyecto, puedes firmarlo con las herramientas del SDK:

```powershell
cd 'C:\Users\Admin\Desktop\app de sueldo\mobile\android'

$buildTools = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
$unsigned = 'app\build\outputs\apk\release\app-release-unsigned.apk'
$aligned = 'app\build\outputs\apk\release\app-release-aligned.apk'
$signed = 'app\build\outputs\apk\release\app-release.apk'

& (Join-Path $buildTools 'zipalign.exe') -p -f 4 $unsigned $aligned

& (Join-Path $buildTools 'apksigner.bat') sign `
  --ks finanzas-mama-release.keystore `
  --ks-key-alias finanzasmama `
  --out $signed `
  $aligned

& (Join-Path $buildTools 'apksigner.bat') verify --verbose $signed
```

Guarda la llave y sus contraseñas fuera de Git. Para publicar en Google Play, usa siempre la misma llave de release.

---

## 5. Compilar desde Android Studio

1. Ejecuta `npm run cap:sync` dentro de `mobile/`.
2. Abre Android Studio y selecciona la carpeta **`mobile/android/`**.
3. Espera a que termine **Gradle Sync**.
4. Para debug: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
5. Para release: **Build → Generate Signed Bundle / APK… → APK**, selecciona o crea la llave y elige la variante `release`.

---

## 6. Configurar la conexión al servidor en el teléfono

1. Instala el APK en el teléfono de mamá.
2. Abre **Ajustes** en la app.
3. En **URL del servidor (HTTPS)** usa la dirección del backend desplegado, por ejemplo:

   ```text
   https://tu-servidor.onrender.com
   ```

4. En **API Key (X-API-Key)** pega la misma clave `API_KEY` configurada en el servidor. Puedes usar el botón del ojo para mostrar u ocultar el valor.
5. Toca **Guardar conexión**.
6. Toca **Probar conexión**. La app consulta `GET /health` con la URL y la clave que están visibles en ese momento.
7. Si aparece un error `401 UNAUTHORIZED`, revisa que la API Key coincida exactamente con la del servidor y vuelve a probar. La app seguirá permitiendo registrar movimientos manualmente y conservará la cola offline.
8. Completa también sueldo base, ciclo de pago, próxima fecha de cobro, tasa del día y reserva para pagos fijos.

La URL por defecto de la app es `https://tu-servidor.onrender.com`; cámbiala en Ajustes por la dirección real de tu backend.

---

## 7. Red, voz y comportamiento offline

- `AndroidManifest.xml` declara `INTERNET`, `ACCESS_NETWORK_STATE` y `RECORD_AUDIO`.
- `AndroidManifest.xml` fija `android:usesCleartextTraffic="false"`: las solicitudes de la app deben usar HTTPS; no se permite HTTP en claro en producción.
- El dictado por voz usa el reconocedor de español del sistema Android.
- Los movimientos y aportes a metas se guardan localmente con un `client_id` UUID v4 cuando no hay conexión. Al recuperar internet se reintentan con el mismo `client_id`, evitando duplicados en el servidor.
- `GET /health`, los ajustes y la cola offline siguen disponibles aunque el servidor no responda.
- HTTPS está forzado por `android:usesCleartextTraffic="false"`. Si necesitas probar un backend local por HTTP, usa un túnel HTTPS o una variante de desarrollo que vuelva a declarar `android:networkSecurityConfig` solo para esa prueba y retírala antes de distribuir el APK.

---

## 8. Problemas frecuentes

- **Gradle falla con una versión de Java no soportada**: confirma `java -version`. Debe decir `17.x`; no uses el JDK 25 de Android Studio.
- **Falta `android-35` o `36.0.0`**: instala Platform 35 y Build-Tools 36.0.0 con Android Studio o `sdkmanager`, o define `ANDROID_HOME` con un SDK que ya las tenga.
- **Advertencia `tested up to compileSdk = 34`**: es esperada con Gradle 8.2.1 y Platform 35; no impide compilar.
- **Aparece `app-release-unsigned.apk`**: configura `keystore.properties` o firma el archivo con `apksigner` antes de instalarlo.
- **`'java' no se reconoce`**: configura `JAVA_HOME` con JDK 17 y agrega `%JAVA_HOME%\bin` al `Path`.
- **`SDK location not found`**: crea `mobile/android/local.properties` con `sdk.dir=C\:\\Users\\TU_USUARIO\\AppData\\Local\\Android\\Sdk` o define `ANDROID_HOME` correctamente.
- **Gradle no descarga dependencias**: verifica internet, proxy y que `gradle-wrapper.properties` apunte a Gradle 8.2.1.
- **La app abre una versión anterior**: vuelve a ejecutar `npm run build`, `npx cap sync android` y recompila el APK.
- **La conexión falla**: confirma que el servidor esté despierto, que uses HTTPS en producción, que `API_KEY` coincida y que `/health` responda desde el navegador o con `curl`.
