import './src/app/polyfills';

import { registerRootComponent } from 'expo';

import App from './src/app/App';
import { registerBackgroundTask } from './src/app/headless';

registerBackgroundTask();
registerRootComponent(App);
