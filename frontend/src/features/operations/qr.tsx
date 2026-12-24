import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";

export function UnitQr({ code }: { code: string }) {
  const { t } = useLocale();
  const [image, setImage] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void import("qrcode")
      .then(({ default: qrcode }) =>
        qrcode.toDataURL(code, {
          width: 180,
          margin: 2,
          errorCorrectionLevel: "M",
        }),
      )
      .then((data) => {
        if (active) setImage(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [code]);
  return failed ? (
    <p className="form-error">{t("Unable to generate a unit QR code.")}</p>
  ) : image ? (
    <figure>
      <img
        src={image}
        alt={t("QR code for {code}", { code })}
        width="180"
        height="180"
        className="rounded-md"
      />
      <figcaption className="text-xs text-muted-foreground">{code}</figcaption>
    </figure>
  ) : null;
}

export function ScanQr({ onScan }: { onScan: (code: string) => void }) {
  const { t } = useLocale();
  const video = useRef<HTMLVideoElement>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const scan = useRef(onScan);
  useEffect(() => {
    scan.current = onScan;
  }, [onScan]);
  useEffect(() => {
    if (!scanning || !video.current) return;
    const target = video.current;
    let active = true;
    let controller: { stop: () => void } | undefined;
    void import("@zxing/browser")
      .then(async ({ BrowserQRCodeReader }) => {
        if (!active) return;
        const reader = new BrowserQRCodeReader();
        controller = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } } },
          target,
          (result, _error, controls) => {
            const text = result?.getText();
            if (active && text && /^BB-[A-F0-9]{24}$/.test(text)) {
              controls.stop();
              scan.current(text);
              setScanning(false);
            }
          },
        );
        if (!active) controller.stop();
      })
      .catch(() => {
        if (active) {
          setError("Camera access is unavailable. Search using the unit ID.");
          setScanning(false);
        }
      });
    return () => {
      active = false;
      controller?.stop();
    };
  }, [scanning]);
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setError("");
          setScanning(!scanning);
        }}
      >
        {t(scanning ? "Stop scanning" : "Scan QR code")}
      </Button>
      {scanning && (
        <video
          className="max-h-52 w-full rounded-lg"
          ref={video}
          autoPlay
          muted
          playsInline
          aria-label={t("Blood unit QR camera")}
        />
      )}
      {error && (
        <p role="alert" className="form-error">
          {t(error)}
        </p>
      )}
    </div>
  );
}
