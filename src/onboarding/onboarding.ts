import { mount } from './app';
import { browserDeps } from './bridge';

mount(document, browserDeps());
