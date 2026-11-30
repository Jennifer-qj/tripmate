const integrationError = (status, message) =>
  Object.assign(new Error(message), { status });
const jsonFrom = async (response) => {
  if (!response.ok)
    throw integrationError(502, "外部服务暂时不可用，请稍后重试");
  return response.json();
};

export async function exchangeWechatCode(env, code, transport = fetch) {
  if (!env.WECHAT_APP_ID || !env.WECHAT_APP_SECRET)
    throw integrationError(503, "微信登录等待小程序账号配置");
  if (typeof code !== "string" || !code || code.length > 300)
    throw integrationError(400, "微信登录凭证不正确");
  const query = new URLSearchParams({
    appid: env.WECHAT_APP_ID,
    secret: env.WECHAT_APP_SECRET,
    js_code: code,
    grant_type: "authorization_code",
  });
  const result = await jsonFrom(
    await transport("https://api.weixin.qq.com/sns/jscode2session?" + query, {
      signal: AbortSignal.timeout(15000),
    }),
  );
  if (result.errcode || typeof result.openid !== "string" || !result.openid)
    throw integrationError(401, "微信登录凭证已过期，请重新登录");
  // session_key stays at WeChat and is never returned to either client.
  return result.openid;
}

let wechatTokenCache;
async function wechatAccessToken(env, transport) {
  if (
    wechatTokenCache?.appid === env.WECHAT_APP_ID &&
    wechatTokenCache.until > Date.now()
  )
    return wechatTokenCache.value;
  if (!env.WECHAT_APP_ID || !env.WECHAT_APP_SECRET)
    throw integrationError(503, "文字审核等待小程序账号配置");
  const result = await jsonFrom(
    await transport("https://api.weixin.qq.com/cgi-bin/stable_token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "client_credential",
        appid: env.WECHAT_APP_ID,
        secret: env.WECHAT_APP_SECRET,
      }),
      signal: AbortSignal.timeout(15000),
    }),
  );
  if (!result.access_token)
    throw integrationError(502, "审核服务登录失败，请稍后重试");
  wechatTokenCache = {
    appid: env.WECHAT_APP_ID,
    value: result.access_token,
    until: Date.now() + Math.max(0, Number(result.expires_in) - 120) * 1000,
  };
  return result.access_token;
}

export async function moderateText(env, text, openid, transport = fetch) {
  const provider = env.MODERATION_PROVIDER || "manual";
  if (provider === "manual")
    return { provider: "manual", status: "unreviewed" };
  if (provider === "openai") {
    if (!env.OPENAI_API_KEY)
      throw integrationError(503, "自动文字审核等待密钥配置");
    const result = await jsonFrom(
      await transport(
        (env.MODERATION_BASE_URL || "https://api.openai.com/v1").replace(
          /\/$/,
          "",
        ) + "/moderations",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + env.OPENAI_API_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: env.MODERATION_MODEL || "omni-moderation-latest",
            input: text.slice(0, 15000),
          }),
          signal: AbortSignal.timeout(20000),
        },
      ),
    );
    if (typeof result.results?.[0]?.flagged !== "boolean")
      throw integrationError(502, "审核结果不完整，请重试");
    return { provider, status: result.results[0].flagged ? "reject" : "pass" };
  }
  if (provider === "wechat") {
    if (!openid) return { provider, status: "review" };
    const token = await wechatAccessToken(env, transport);
    const result = await jsonFrom(
      await transport(
        "https://api.weixin.qq.com/wxa/msg_sec_check?access_token=" +
          encodeURIComponent(token),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version: 2,
            scene: 2,
            openid,
            content: text.slice(0, 10000),
          }),
          signal: AbortSignal.timeout(20000),
        },
      ),
    );
    if (
      result.errcode ||
      !["pass", "review", "risky"].includes(result.result?.suggest)
    )
      throw integrationError(502, "审核暂时无法完成，请重试");
    return {
      provider,
      status: { pass: "pass", review: "review", risky: "reject" }[
        result.result.suggest
      ],
    };
  }
  throw integrationError(503, "文字审核配置不正确");
}
