// The app's starting rules, for the live agents on the website. Nothing is saved, and there is no AI model here.
import { RULES } from '../../app/src/rules.js';

export const settings = Object.fromEntries(Object.entries(RULES).map(([k, [start]]) => [k, start]));
export const model = { url: '', name: '' };
