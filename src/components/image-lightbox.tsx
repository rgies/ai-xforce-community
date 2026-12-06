"use client";

import { useEffect, useId, useRef, useState } from "react";
import "./image-lightbox.css";

export type LightboxImage = { src: string; name: string; downloadUrl: string };

export function ImageLightbox({ images, initialIndex, onClose }: {
  images: readonly LightboxImage[]; initialIndex: number; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const viewportRef = useRef<HTMLDivElement>(null);
  const image = images[index];

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  function move(delta: number) {
    if (images.length < 2) return;
    setIndex(i => (i + delta + images.length) % images.length);
    setZoom(false);
    setStatus("loading");
    viewportRef.current?.scrollTo(0, 0);
  }

  if (!image) return null;
  return <dialog ref={ref} className="xf-lightbox" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    onKeyDown={event => {
      if (images.length > 1 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
      }
    }}>
    <div className="xf-lightbox-shell">
      <header className="xf-lightbox-header">
        <div className="xf-lightbox-heading">
          <span className="xf-lightbox-eyebrow">AI-XFORCE · BILDVORSCHAU</span>
          <h2 id={titleId}>{image.name}</h2>
        </div>
        <button ref={closeRef} type="button" className="xf-lightbox-action" aria-label="Vorschau schließen" onClick={onClose}>×</button>
      </header>
      <div ref={viewportRef} className={"xf-lightbox-viewport" + (zoom ? " zoomed" : "")} tabIndex={zoom ? 0 : undefined} aria-label="Bildansicht">
        {status === "loading" && <span className="xf-lightbox-status" role="status">Bild wird geladen …</span>}
        {status === "error" && <p className="xf-lightbox-status" role="status">Bild nicht verfügbar. Die temporäre Datei ist möglicherweise abgelaufen.</p>}
        {status !== "error" && <img key={image.src} src={image.src} alt={image.name}
          className={status === "loading" ? "loading" : undefined}
          onLoad={() => setStatus("ready")} onError={() => setStatus("error")} />}
      </div>
      <footer className="xf-lightbox-footer">
        <div className="xf-lightbox-nav">
          {images.length > 1 && <>
            <button type="button" className="xf-lightbox-action" aria-label="Vorheriges Bild" onClick={() => move(-1)}>‹</button>
            <span aria-live="polite">{index + 1} / {images.length}</span>
            <button type="button" className="xf-lightbox-action" aria-label="Nächstes Bild" onClick={() => move(1)}>›</button>
          </>}
        </div>
        <div className="xf-lightbox-nav">
          <button type="button" className="xf-lightbox-action" aria-pressed={zoom} disabled={status !== "ready"}
            onClick={() => { setZoom(z => !z); viewportRef.current?.scrollTo(0, 0); }}>{zoom ? "Einpassen" : "Originalgröße"}</button>
          <a className="xf-lightbox-action" href={image.downloadUrl} download={image.name}>Download</a>
        </div>
      </footer>
    </div>
  </dialog>;
}
