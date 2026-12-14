import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** Renders `data` as a QR <img>. `onReady` gets the PNG data URL (for download buttons). */
export const QrImage: React.FC<{ data: string; size?: number; className?: string; alt: string; onReady?: (url: string) => void }> = ({ data, size = 220, className, alt, onReady }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(data, { width: size * 2, margin: 1, errorCorrectionLevel: 'M' }).then((u) => {
      if (!live) return;
      setUrl(u);
      onReady?.(u);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, size]);
  return url ? <img src={url} width={size} height={size} alt={alt} className={className} style={{ imageRendering: 'pixelated' }} /> : <div style={{ width: size, height: size }} className={`animate-pulse bg-white/10 ${className || ''}`} />;
};
