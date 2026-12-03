import { API_BASE } from './config.js';

const $ = id => document.getElementById(id);
const endpoint = new URL((API_BASE || location.origin) + '/api/health');
const direct = $('direct');
direct.href = endpoint.href;
direct.hidden = false;
let report = '';

async function check(method, id) {
  const url = new URL(endpoint);
  url.searchParams.set('check', 'storage');
  url.searchParams.set('probe', id);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const options = { method, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' };
  if (controller) options.signal = controller.signal;
  if (method === 'POST') {
    options.headers = { 'Content-Type': 'application/json', Authorization: 'Tripmate-Diagnostic', 'X-Requested-With': 'Tripmate' };
    options.body = '{}';
  }
  let timer;
  async function read() {
    const response = await fetch(url.href, options);
    if (!response.ok) return {kind: 'http', text: '服务返回 HTTP ' + response.status};
    const value = await response.json().catch(() => null);
    if (!value?.ok || !value.storage) return {kind:'response',text:'服务有响应，未确认行程存储可用'};
    if (value.ready !== true) return {kind:'reachable',text:'连接通过，当前版本只报告了存储绑定'};
    return {kind:'ok',text:'通过'};
  }
  try {
    return await Promise.race([read(), new Promise(resolve => {
      timer = setTimeout(() => { resolve({kind:'timeout',text:'等待 12 秒后超时'}); controller?.abort(); },12000);
    })]);
  } catch { return {kind:'network',text:'浏览器未收到可读取的响应'}; }
  finally { clearTimeout(timer); }
}

async function run() {
  $('retry').disabled = true;
  $('copyResult').hidden = true;
  $('readResult').textContent = '正在检测…';
  $('postResult').textContent = '正在检测…';
  $('advice').textContent = '';
  const id = Array.from(crypto.getRandomValues(new Uint8Array(5)), n => n.toString(16).padStart(2,'0')).join('');
  const at = new Date().toISOString();
  $('reference').textContent = '检测编号 ' + id;
  const [read,post] = await Promise.all([check('GET',id),check('POST',id)]);
  $('readResult').textContent = read.text;
  $('postResult').textContent = post.text;
  let advice = '这台设备现在可以读取云端并提交请求。返回原邀请后再点「加入行程」。';
  const reached = result => ['ok','reachable'].includes(result.kind);
  if (!reached(read) || !reached(post)) {
    if (read.kind === 'http' || post.kind === 'http' || read.kind === 'response' || post.kind === 'response') {
      advice = '服务有响应。可以复制检测结果，按状态排查服务或数据库。';
    } else if (reached(read)) {
      advice = '读取成功，提交请求失败。可在原加入窗口点「在服务域名打开」，再用原邀请码加入。';
    } else if (reached(post)) {
      advice = '提交测试通过，读取暂时失败。请再检测一次。';
    } else {
      advice = '两项请求都没有收到结果。可点下方「单独打开服务状态」，把显示内容与检测编号一起反馈。';
    }
  }
  $('advice').textContent = advice;
  report = ['Tripmate '+id,at,endpoint.host,'行程服务 '+read.text,'提交请求 '+post.text].join('\n');
  $('copyResult').hidden = false;
  $('retry').disabled = false;
}
$('retry').onclick = run;
$('copyResult').onclick = async () => {
  try { await navigator.clipboard.writeText(report); $('advice').textContent = '检测结果已复制。'; }
  catch { $('advice').innerText = report; }
};
run();