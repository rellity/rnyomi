import './src/app/polyfills';
import { installLogCapture } from './src/data/logs/logCapture';
import { rnyomiNative } from './src/data/native/RnyomiNative';

import { registerRootComponent } from 'expo';

import App from './src/app/App';
import { registerBackgroundTask } from './src/app/headless';

installLogCapture(rnyomiNative());
registerBackgroundTask();
registerRootComponent(App);
