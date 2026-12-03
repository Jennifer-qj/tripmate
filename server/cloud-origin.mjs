export const defaultOrigin = 'https://tripmate-jennifer-live.eupqzrnctdgj.chatgpt.site';

export function cloudOrigin(input) {
  const value = input?.trim() || defaultOrigin;
  let url;
  try { url = new URL(value); } catch { throw Error('Tripmate 行程服务地址必须是有效的 HTTPS 域名'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.port)
    throw Error('Tripmate 行程服务地址只接受 HTTPS 域名');
  return url.origin;
}

export function pagesConfig(input) {
  return 'export const CLOUD_ORIGIN = ' + JSON.stringify(cloudOrigin(input)) + ';\n' +
    "export const API_BASE = ['localhost','127.0.0.1'].includes(location.hostname) || location.origin === CLOUD_ORIGIN ? '' : CLOUD_ORIGIN;\n";
}

export const sameOriginConfig = "export const CLOUD_ORIGIN = location.origin;\nexport const API_BASE = '';\n";
