// Valores que inyecta GitHub Actions al compilar. En local quedan los de por defecto.
const apkVersion = Number(process.env.APK_VERSION || 1);

module.exports = {
  expo: {
    name: 'Mando',
    slug: 'mando',
    version: process.env.APP_VERSION || require('./package.json').version,
    orientation: 'default',
    icon: './assets/icon.png',
    userInterfaceStyle: 'dark',
    backgroundColor: '#000000',
    android: {
      package: 'app.mando.control',
      versionCode: apkVersion,
      allowBackup: false,
      adaptiveIcon: {
        backgroundColor: '#000000',
        foregroundImage: './assets/android-icon-foreground.png',
        monochromeImage: './assets/android-icon-foreground.png',
      },
      permissions: ['android.permission.REQUEST_INSTALL_PACKAGES'],
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: '#000000' }],
      ['expo-build-properties', { android: { enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true } }],
      ['expo-camera', { cameraPermission: 'Mando usa la cámara solo para leer el QR de tu PC.', microphonePermission: false }],
      ['expo-speech-recognition', { microphonePermission: 'Mando usa el micrófono para que le hables a Claude.', androidSpeechServicePackages: ['com.google.android.googlequicksearchbox', 'com.google.android.tts'] }],
      ['expo-secure-store', { configureAndroidBackup: false }],
      './plugins/withReleaseSigning',
    ],
    extra: {
      updateRepo: process.env.GITHUB_REPOSITORY || '',
      runtime: process.env.RUNTIME || 'dev',
      apkVersion,
    },
  },
};
