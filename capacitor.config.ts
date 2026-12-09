import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lovelink.app',
  appName: 'LOVE LINK',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
