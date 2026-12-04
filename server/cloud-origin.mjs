export const defaultOrigin = 'https://cloudrise-quest-d3fkj7urcb60d66a-1353186896.ap-shanghai.app.tcloudbase.com/tripmate';
export const gatewayPath = '/tripmate';

export function cloudOrigin(input) {
  const value = input?.trim() || defaultOrigin;
  let url;
  try { url = new URL(value); } catch { throw Error('Tripmate 行程服务地址必须是有效的 HTTPS 域名'); }
  const prefix = url.pathname.replace(/\/$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || (prefix !== '' && prefix !== gatewayPath) || url.search || url.hash || url.port)
    throw Error('Tripmate 行程服务地址须使用 HTTPS，路径可以留空或填写 /tripmate');
  return url.origin + prefix;
}

export function pagesConfig(input) {
  return 'export const CLOUD_ORIGIN = ' + JSON.stringify(cloudOrigin(input)) + ';\n' +
    "export const API_BASE = ['localhost','127.0.0.1'].includes(location.hostname) ? '' : CLOUD_ORIGIN;\n";
}

export const sameOriginConfig = "export const CLOUD_ORIGIN = new URL('./', import.meta.url).href.replace(/\\/$/, '');\nexport const API_BASE = CLOUD_ORIGIN;\n";
