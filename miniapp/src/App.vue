<script>
import { health, sync, rememberInvite } from "./api.js";
let timer;
export default {
  onLaunch(options) {
    if (options.query?.trip) rememberInvite(options.query.trip);
    health();
    uni.onNetworkStatusChange((state) => {
      if (state.isConnected) sync();
    });
  },
  onShow() {
    clearInterval(timer);
    sync();
    timer = setInterval(sync, 4000);
  },
  onHide() {
    clearInterval(timer);
  },
};
</script>
<style>
page {
  background: #f6f8f4;
  color: #243b32;
  font-family:
    system-ui,
    -apple-system,
    sans-serif;
  font-size: 16px;
}
view,
text,
input,
textarea {
  box-sizing: border-box;
}
button {
  font-size: 15px;
  border-radius: 12px;
  padding: 0 14px;
  line-height: 2.6;
  margin: 0;
  background: #e7f0e9;
  color: #346b52;
}
button::after {
  border: none;
}
button.primary {
  background: #346b52;
  color: white;
}
.page {
  padding: 22px 18px 130px;
}
.card {
  background: white;
  border: 1px solid #dce5dc;
  border-radius: 18px;
  padding: 20px;
  margin-bottom: 18px;
}
.hero {
  background: #e4eee4;
  padding: 26px 22px;
  border-radius: 22px;
  margin-bottom: 22px;
}
.title {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.5;
  display: block;
  margin-bottom: 14px;
}
.subtitle {
  font-size: 19px;
  font-weight: 600;
  display: block;
  margin-bottom: 14px;
}
.muted {
  color: #63766e;
  font-size: 14px;
  line-height: 1.8;
}
.row {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.between {
  justify-content: space-between;
}
.stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.field {
  margin-bottom: 16px;
}
.field-label {
  display: block;
  font-size: 14px;
  color: #63766e;
  margin-bottom: 7px;
}
input,
textarea {
  border: 1px solid #cfdbd1;
  border-radius: 10px;
  background: white;
  width: 100%;
  padding: 11px 12px;
  min-height: 44px;
  font-size: 16px;
}
textarea {
  min-height: 120px;
}
.picker {
  padding: 12px;
  border: 1px solid #cfdbd1;
  border-radius: 10px;
  background: white;
}
.notice {
  padding: 14px;
  background: #edf2e9;
  border-radius: 12px;
  color: #51664c;
  font-size: 14px;
  line-height: 1.8;
  margin-bottom: 18px;
}
.item {
  padding: 16px 0;
  border-bottom: 1px solid #e6ece4;
}
.item:last-child {
  border-bottom: none;
}
.pill {
  display: inline-block;
  background: #e7f0e9;
  color: #346b52;
  border-radius: 30px;
  padding: 4px 10px;
  font-size: 13px;
}
.empty {
  text-align: center;
  padding: 28px 12px;
  color: #63766e;
  line-height: 1.9;
}
.danger {
  color: #a74635;
}
.line {
  height: 1px;
  background: #dce5dc;
  margin: 16px 0;
}
.wide {
  width: 100%;
}
.amount {
  font-size: 25px;
  font-weight: 600;
}
.small-button {
  font-size: 13px;
  line-height: 2.3;
  padding: 0 10px;
}
.dialog-mask {
  position: fixed;
  inset: 0;
  background: #243b3266;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.dialog-card {
  background: white;
  border-radius: 20px;
  padding: 22px;
  width: 100%;
  max-width: 600px;
  max-height: 85vh;
  overflow: auto;
}
.body-text {
  white-space: pre-wrap;
  line-height: 1.85;
  word-break: break-all;
}
.grid-menu {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.grid-menu button {
  font-size: 14px;
  line-height: 2;
  padding: 18px 5px;
}
.tag-done {
  background: #d9edde;
  color: #326343;
}
.photo {
  width: 100%;
  height: 240px;
  border-radius: 12px;
}
.map {
  width: 100%;
  height: 300px;
  border-radius: 12px;
}
</style>
