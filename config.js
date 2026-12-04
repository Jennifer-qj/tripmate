// The GitHub Pages frontend calls this service. Development uses the local API.
export const CLOUD_ORIGIN = 'https://cloudrise-quest-d3fkj7urcb60d66a-1353186896.ap-shanghai.app.tcloudbase.com/tripmate';
export const API_BASE = ['localhost', '127.0.0.1'].includes(location.hostname) ? '' : CLOUD_ORIGIN;
