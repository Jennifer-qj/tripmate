// The GitHub Pages frontend calls this service. Development uses the local API.
export const CLOUD_ORIGIN = 'https://tripmate-jennifer-live.eupqzrnctdgj.chatgpt.site';
export const API_BASE = ['localhost', '127.0.0.1'].includes(location.hostname) || location.origin === CLOUD_ORIGIN ? '' : CLOUD_ORIGIN;
