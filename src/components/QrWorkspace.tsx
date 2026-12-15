// QR Code 產生 / 辨識工作區（專用）：兩個分頁各自流程。
// 產生：文字/網址或 Wi-Fi → 本機編碼成 PNG → 扣點成功才顯示與開放下載。
// 辨識：先在本機解碼，找不到 QR Code 直接報錯、不扣點；找到才扣點顯示內容。
// 全部瀏覽器端處理，不使用 AI。Wi-Fi QR 內含密碼明文，介面上明講。
"use client";
import { useState } from "react";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { QrCode, ScanLine, Copy, Check, ExternalLink, Download } from "lucide-react";
import { getTool } from "@/lib/tools";
import { buildWifiQrString, type WifiEncryption } from "@/lib/image-tools";
import { downloadBlob } from "@/lib/download";
import {
  useToolPricing,
  useChargedRunner,
  loadImageFile,
  canvasToBlob,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-qr")!;
type Tab = "generate" | "decode";
type ContentType = "text" | "wifi";

/** 在多個尺寸下嘗試解碼（原圖太大或太小時 jsQR 都可能找不到）。 */
async function decodeQrFromFile(file: File): Promise<string | null> {
  const { img } = await loadImageFile(file);
  const maxEdges = [1600, 1000, 640, 320];
  const tried = new Set<string>();
  for (const maxEdge of maxEdges) {
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const key = `${w}x${h}`;
    if (tried.has(key)) continue;
    tried.add(key);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const found = jsQR(data.data, w, h, { inversionAttempts: "attemptBoth" });
    if (found?.data) return found.data;
  }
  return null;
}

export function QrWorkspace() {
  const pricing = useToolPricing("qrCode", 5);
  const { runnerJob, dismissJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "img-qr" && runnerJob.status === "running";

  const [tab, setTab] = useState<Tab>("generate");
  const [contentType, setContentType] = useState<ContentType>("text");
  const [text, setText] = useState("");
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [encryption, setEncryption] = useState<WifiEncryption>("WPA");
  const [size, setSize] = useState("512");
  const [ecLevel, setEcLevel] = useState<"L" | "M" | "Q" | "H">("M");
  const [error, setError] = useState("");
  const [qrOut, setQrOut] = useState<OutFile | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [decoding, setDecoding] = useState(false);

  function buildContent(): string | null {
    if (contentType === "wifi") {
      if (!ssid.trim()) {
        setError("請輸入 Wi-Fi 名稱（SSID）");
        return null;
      }
      return buildWifiQrString({ ssid: ssid.trim(), password, encryption });
    }
    if (!text.trim()) {
      setError("請輸入要放進 QR Code 的文字或網址");
      return null;
    }
    return text.trim();
  }

  function generate() {
    const content = buildContent();
    if (!content) return;
    setError("");
    setQrOut(null);
    setQrUrl(null);
    dismissJob();
    const px = Number(size);
    run({
      toolId: "img-qr",
      toolName: TOOL.name,
      inputNames: ["QR Code 內容"],
      inputSize: new TextEncoder().encode(content).length,
      params: { mode: "generate", contentType, size: px, errorCorrection: ecLevel },
      render: async (report) => {
        report(40, "產生 QR Code…");
        const canvas = document.createElement("canvas");
        try {
          await QRCode.toCanvas(canvas, content, {
            width: px,
            margin: 2,
            errorCorrectionLevel: ecLevel,
          });
        } catch {
          throw new Error("內容太長，無法產生 QR Code，請縮短內容或降低容錯等級");
        }
        const blob = await canvasToBlob(canvas, "image/png");
        return { outs: [{ name: `qrcode-${px}px.png`, blob }] };
      },
      onDone: (r) => {
        const out = r.outs[0] ?? null;
        setQrOut(out);
        setQrUrl(out ? URL.createObjectURL(out.blob) : null);
      },
      onError: setError,
    });
  }

  async function onDecodeFile(f: File) {
    setError("");
    setDecoded(null);
    setCopied(false);
    dismissJob();
    setDecoding(true);
    let content: string | null = null;
    try {
      content = await decodeQrFromFile(f);
    } catch (e) {
      setDecoding(false);
      setError(e instanceof Error ? e.message : "圖片無法讀取");
      return;
    }
    setDecoding(false);
    if (!content) {
      // 解碼先行：找不到就不建立任務、不扣點。
      setError("找不到 QR Code：這張圖片裡沒有可辨識的 QR Code（沒有扣點）。請確認圖片清晰、QR Code 完整入鏡。");
      return;
    }
    const found = content;
    run({
      toolId: "img-qr",
      toolName: TOOL.name,
      inputNames: [f.name],
      inputSize: f.size,
      params: { mode: "decode" },
      render: async () => ({ outs: [], data: found }),
      onDone: () => setDecoded(found),
      onError: setError,
    });
  }

  async function copyDecoded() {
    if (!decoded) return;
    try {
      await navigator.clipboard.writeText(decoded);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("複製失敗，請手動選取文字複製");
    }
  }

  const decodedIsUrl = decoded !== null && /^https?:\/\/\S+$/i.test(decoded.trim());

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="text-base font-black text-[#0F172A]">QR Code 產生 / 辨識</h3>
          <p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">
            產生文字、網址或 Wi-Fi 連線 QR Code，或上傳圖片辨識 QR Code 內容。
            辨識不到 QR Code 時不扣點。全部在瀏覽器端處理，不使用 AI。
          </p>
          {pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="QR Code" />
            </div>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTab("generate")}
              className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition ${
                tab === "generate"
                  ? "bg-[#0284C7] text-white shadow-md shadow-[#0284C7]/20"
                  : "border-2 border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0284C7]"
              }`}
            >
              <QrCode className="h-4 w-4" /> 產生 QR Code
            </button>
            <button
              type="button"
              onClick={() => setTab("decode")}
              className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition ${
                tab === "decode"
                  ? "bg-[#0284C7] text-white shadow-md shadow-[#0284C7]/20"
                  : "border-2 border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0284C7]"
              }`}
            >
              <ScanLine className="h-4 w-4" /> 辨識 QR Code
            </button>
          </div>
          <div className="mt-4">
            <ErrorBox message={error} />
          </div>

          {tab === "generate" ? (
            <div className="mt-5 space-y-4">
              <div>
                <span className={labelCls}>內容類型</span>
                <div className="mt-2">
                  <ChipGroup
                    options={[
                      { value: "text" as ContentType, label: "文字 / 網址" },
                      { value: "wifi" as ContentType, label: "Wi-Fi 連線" },
                    ]}
                    value={contentType}
                    onChange={setContentType}
                  />
                </div>
              </div>
              {contentType === "text" ? (
                <div>
                  <label className={labelCls} htmlFor="qr-text">
                    文字或網址
                  </label>
                  <textarea
                    id="qr-text"
                    className={`${inputCls} mt-1.5`}
                    rows={3}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="例如：https://example.com 或一段文字"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className={labelCls} htmlFor="qr-ssid">
                      Wi-Fi 名稱（SSID）
                    </label>
                    <input
                      id="qr-ssid"
                      className={`${inputCls} mt-1.5`}
                      value={ssid}
                      onChange={(e) => setSsid(e.target.value)}
                      placeholder="例如：HomeWiFi"
                    />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="qr-password">
                      Wi-Fi 密碼
                    </label>
                    <input
                      id="qr-password"
                      type="text"
                      className={`${inputCls} mt-1.5`}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Wi-Fi 密碼"
                      disabled={encryption === "nopass"}
                    />
                  </div>
                  <div>
                    <span className={labelCls}>加密方式</span>
                    <div className="mt-2">
                      <ChipGroup
                        options={[
                          { value: "WPA" as WifiEncryption, label: "WPA / WPA2" },
                          { value: "WEP" as WifiEncryption, label: "WEP" },
                          { value: "nopass" as WifiEncryption, label: "無密碼" },
                        ]}
                        value={encryption}
                        onChange={setEncryption}
                      />
                    </div>
                  </div>
                  <p className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-3 text-xs font-bold leading-relaxed text-amber-800">
                    注意：Wi-Fi QR Code 內含密碼明文，任何掃到的人都能連上你的網路，請勿公開分享這張 QR 圖。
                  </p>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <span className={labelCls}>圖片尺寸</span>
                  <div className="mt-2">
                    <ChipGroup
                      options={[
                        { value: "256", label: "256px" },
                        { value: "512", label: "512px" },
                        { value: "1024", label: "1024px" },
                      ]}
                      value={size}
                      onChange={setSize}
                    />
                  </div>
                </div>
                <div>
                  <span className={labelCls}>容錯等級（越高越耐遮擋、圖案越密）</span>
                  <div className="mt-2">
                    <ChipGroup
                      options={[
                        { value: "L" as const, label: "L 約7%" },
                        { value: "M" as const, label: "M 約15%" },
                        { value: "Q" as const, label: "Q 約25%" },
                        { value: "H" as const, label: "H 約30%" },
                      ]}
                      value={ecLevel}
                      onChange={setEcLevel}
                    />
                  </div>
                </div>
              </div>
              {qrOut && qrUrl && (
                <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5 text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrUrl}
                    alt="產生的 QR Code"
                    data-testid="result-image"
                    className="mx-auto h-auto w-56 max-w-full rounded-2xl border border-[#E2E8F0] bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => downloadBlob(qrOut.blob, qrOut.name)}
                    className="mx-auto mt-4 flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
                  >
                    <Download className="h-4 w-4" /> 下載 {qrOut.name}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <UploadBox
                label="上傳含有 QR Code 的圖片"
                hint="支援 JPG / PNG / WebP，辨識不到不扣點"
                onFile={onDecodeFile}
              />
              {decoding && <p className="text-sm font-bold text-[#475569]">辨識中…</p>}
              {decoded !== null && (
                <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
                  <div className="text-sm font-black text-emerald-700">辨識結果</div>
                  <p
                    data-testid="qr-decoded-text"
                    className="mt-2 break-all rounded-2xl bg-white p-4 text-sm font-medium text-[#0F172A]"
                  >
                    {decoded}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={copyDecoded}
                      className="flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white transition hover:bg-emerald-700"
                    >
                      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copied ? "已複製" : "複製內容"}
                    </button>
                    {decodedIsUrl && (
                      <a
                        href={decoded.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <ExternalLink className="h-4 w-4" /> 開啟連結
                      </a>
                    )}
                  </div>
                  <p className="mt-2 text-xs font-medium text-[#64748B]">
                    開啟連結前請確認網址可信，QR Code 可能被用來導向釣魚網站。
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <QrCode className="h-4 w-4 text-[#0284C7]" /> {tab === "generate" ? "產生" : "辨識"}
          </h4>
          <div className="mt-3">
            <PriceLine pricing={pricing} unit={tab === "generate" ? "產生" : "成功辨識"} />
          </div>
          {tab === "generate" ? (
            <div className="mt-4">
              <RunButton running={running} disabled={pricing.disabled} onClick={generate}>
                產生 QR Code（消耗 {pricing.cost} 點）
              </RunButton>
            </div>
          ) : (
            <p className="mt-3 text-xs font-medium leading-relaxed text-[#64748B]">
              上傳圖片後自動辨識；找到 QR Code 才扣 {pricing.cost} 點，找不到完全不扣點。
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
