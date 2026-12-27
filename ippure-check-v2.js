// Shadowrocket 主动出口 IP / 风险查询脚本（v2）
// 第三方镜像会看到出口 IP；脚本不读取或发送订阅、节点密码或凭据。
var MIRROR_URL = "https://my.123169.xyz/v1/info";
var OFFICIAL_URL = "https://my.ippure.com/v1/info";
var STORE_KEY = "ippure_check_v2_last";
var finished = false;
function done() { if (!finished) { finished = true; $done(); } }
function notify(t, s, b) { $notification.post(t, s || "", b || ""); }
function runType() { try { var m = (typeof $argument === "string" ? $argument : "").match(/(?:^|[,&;\s])TYPE=([A-Z]+)/i); return m ? String(m[1]).toUpperCase() : ""; } catch (e) { return ""; } }
function isEventRun() { return runType() === "EVENT"; }
function isCronRun() { return runType() === "CRON"; }
function has(v) { return v !== undefined && v !== null && v !== ""; }
function first(o, keys) { for (var i = 0; o && i < keys.length; i++) if (has(o[keys[i]])) return o[keys[i]]; }
function normalize(raw) {
  if (!raw || typeof raw !== "object") return {};
  if (raw.data && typeof raw.data === "object") raw = raw.data;
  var a = raw.asn, company = raw.company, asn = a, org;
  if (a && typeof a === "object") { asn = first(a, ["asn", "number"]); org = first(a, ["org", "organization", "name"]); }
  if (company && typeof company === "object") org = org || first(company, ["name", "organization"]);
  return { ip:first(raw,["ip","ip_address"]), city:first(raw,["city"]), region:first(raw,["region","region_name"]), country:first(raw,["country","country_name"]), asn:asn, asOrganization:first(raw,["asOrganization","as_organization","org"]) || org, fraudScore:first(raw,["fraudScore","fraud_score"]), isResidential:first(raw,["isResidential","is_residential"]), isBroadcast:first(raw,["isBroadcast","is_broadcast"]), isVpn:first(raw,["isVpn","is_vpn"]), isProxy:first(raw,["isProxy","is_proxy"]), isTor:first(raw,["isTor","is_tor"]), isDatacenter:first(raw,["isDatacenter","is_datacenter"]), isAbuser:first(raw,["isAbuser","is_abuser"]) };
}
function scoreOf(v) { if (typeof v === "string" && v.trim() !== "") v = Number(v); return typeof v === "number" && isFinite(v) && v >= 0 && v <= 100 ? v : null; }
function boolText(v) { return v === true ? "是" : (v === false ? "否" : "未知"); }
function pick(a, b, k) { return a && has(a[k]) ? a[k] : (b ? b[k] : undefined); }
function merge(a, b) {
  var keys = ["ip","city","region","country","asn","asOrganization","fraudScore","isResidential","isBroadcast","isVpn","isProxy","isTor","isDatacenter","isAbuser"], out = {}, i;
  for (i = 0; i < keys.length; i++) out[keys[i]] = pick(a, b, keys[i]);
  return out;
}
function duplicate(ip) {
  var mode = runType();
  if (mode !== "EVENT" && mode !== "CRON") return false;
  var key = mode === "CRON" ? STORE_KEY + "_cron" : STORE_KEY;
  try {
    if (typeof $persistentStore === "undefined") return false;
    var raw = $persistentStore.read(key), now = Date.now();
    if (raw) {
      var last = JSON.parse(raw);
      if (last.ip === ip) {
        if (mode === "CRON") return true;
        var dt = now - last.time;
        if (dt >= 0 && dt < 600000) return true;
      }
    }
    $persistentStore.write(JSON.stringify({ip:ip,time:now}), key);
  } catch (e) {}
  return false;
}
function asnText(v) { if (!has(v)) return "未知"; var s = String(v); return /^AS/i.test(s) ? s : "AS" + s; }
function show(info, source) {
  if (!info || !info.ip) { notify("出口检测失败", "", "接口没有返回出口 IP。"); done(); return; }
  if (duplicate(info.ip)) { done(); return; }
  var score = scoreOf(info.fraudScore), loc = [];
  if (info.city) loc.push(info.city); if (info.region) loc.push(info.region); if (info.country) loc.push(info.country);
  var location = loc.length ? loc.join(", ") : "未知";
  var risk = score === null ? "未返回" : (score + " / 100（" + (score < 25 ? "低" : (score < 50 ? "中" : "高")) + "风险参考段）");
  var lines = ["出口 IP：" + info.ip, "位置：" + location, "ASN：" + asnText(info.asn), "网络组织：" + (info.asOrganization || "未知"), "住宅属性：" + boolText(info.isResidential), "广播属性：" + boolText(info.isBroadcast), "风险分：" + risk];
  if (info.isVpn !== undefined) lines.push("VPN 标记：" + boolText(info.isVpn));
  if (info.isProxy !== undefined) lines.push("代理标记：" + boolText(info.isProxy));
  if (info.isTor !== undefined) lines.push("Tor 标记：" + boolText(info.isTor));
  if (info.isDatacenter !== undefined) lines.push("数据中心标记：" + boolText(info.isDatacenter));
  if (info.isAbuser !== undefined) lines.push("滥用标记：" + boolText(info.isAbuser));
  if (source) lines.push(source);
  notify("当前出口检测", location + " · " + info.ip, lines.join("\n")); done();
}
function request(url, ok, fail) {
  $httpClient.get({url:url,timeout:10,headers:{"User-Agent":"Mozilla/5.0"}}, function (err, res, body) {
    if (err || !res || !has(body)) { fail(err ? String(err) : "无响应"); return; }
    var status = res.status || res.statusCode; if (status && Number(status) !== 200) { fail("HTTP " + status); return; }
    try { ok(normalize(typeof body === "string" ? JSON.parse(body) : body)); } catch (e) { fail("响应 JSON 无法解析"); }
  });
}
function officialFallback(primary, note) {
  request(OFFICIAL_URL, function (official) { show(merge(primary, official), note); }, function () {
    if (primary && primary.ip) show(primary, note + "；官方补充失败");
    else { notify("出口检测失败", "", "镜像与官方接口均未返回有效结果。"); done(); }
  });
}
request(MIRROR_URL, function (mirror) {
  var score = scoreOf(mirror.fraudScore);
  if (mirror.ip && score !== null && mirror.country && mirror.asn) show(mirror, "数据源：第三方镜像");
  else officialFallback(mirror, "数据源：镜像；已尝试官方补充缺失字段");
}, function () { officialFallback({}, "数据源：官方接口回退；风险分可能不可用"); });
