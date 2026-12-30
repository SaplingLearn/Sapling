"use client";

import React, { useEffect, useRef, useState } from "react";

import { documentOriginalUrl } from "@/lib/api";
import type { DocumentView } from "@/lib/api/documentView";

import { DocumentScreen } from "./DocumentScreen";
import { OriginalBar } from "./OriginalBar";
import { Message } from "./states";
import { useImageZoom } from "./useImageZoom";
import { ZoomTools } from "./ZoomTools";

export function ImageDocument({ view }: { view: DocumentView }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  const { natural, measure, zoom } = useImageZoom(boxRef);
  const url = documentOriginalUrl(view.document_id);

  // The file may have arrived before React was listening for it.
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth) measure(image);
  }, [measure]);

  return (
    <DocumentScreen view={view} bar={<OriginalBar view={view} tools={failed ? undefined : <ZoomTools zoom={zoom} />} />}>
      <div
        ref={boxRef}
        data-testid="original-viewer"
        tabIndex={0}
        role="region"
        aria-label={view.file_name}
        className="flex-1 min-w-0 min-h-0 overflow-auto p-4 pb-24 max-md:p-2 max-md:pb-24 flex"
      >
        {failed ? (
          <Message text="This image could not be opened." downloadUrl={view.has_file ? url : undefined} fileName={view.file_name} />
        ) : (
          <img
            ref={imageRef}
            data-testid="original-image"
            src={url}
            alt={view.file_name}
            onLoad={(e) => measure(e.currentTarget)}
            onError={() => setFailed(true)}
            // Auto margins centre it, and still let a large one be scrolled to.
            className="m-auto block max-w-none shrink-0 bg-white shadow-md"
            style={natural ? { width: (natural.width * zoom.percent) / 100 } : { maxWidth: "100%" }}
          />
        )}
      </div>
    </DocumentScreen>
  );
}
