// The GitHub Pages frontend calls this service. Development uses the local API.
export const API_BASE = ['localhost', '127.0.0.1'].includes(location.hostname)
  ? '' : 'https://tripmate-jennifer-live.eupqzrnctdgj.chatgpt.site';
