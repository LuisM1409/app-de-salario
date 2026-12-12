import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.finanzasmama.app',
  appName: 'Finanzas Mamá',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#F6F4EF',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#F6F4EF',
    },
  },
};

export default config;
