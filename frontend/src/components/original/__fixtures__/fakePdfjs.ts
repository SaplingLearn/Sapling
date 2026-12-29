// pdf.js as jsdom can hold it: an event bus, and a viewer that reports its
// pages as soon as it is given them.

type Handler = (event: never) => void;

export interface FakeOptions {
  pages?: number;
  text?: string;
  /** The loading task rejects with an error of this name. */
  failWith?: string;
}

export function fakePdfjs({ pages = 3, text = "hello", failWith }: FakeOptions = {}) {
  const log = { destroyed: 0, params: [] as Record<string, unknown>[], finds: [] as Record<string, unknown>[] };
  const doc = {
    numPages: pages,
    getPage: async () => ({
      getTextContent: async () => ({ items: text ? [{ str: text }] : [] }),
      getViewport: () => ({ width: 100, height: 140 }),
      render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
    }),
  };

  class EventBus {
    private handlers = new Map<string, Set<Handler>>();
    on(name: string, handler: Handler) {
      this.handlers.set(name, (this.handlers.get(name) ?? new Set()).add(handler));
    }
    off(name: string, handler: Handler) {
      this.handlers.get(name)?.delete(handler);
    }
    dispatch(name: string, event: Record<string, unknown>) {
      if (name === "find") {
        log.finds.push(event);
        this.dispatch("updatefindcontrolstate", { state: 0, matchesCount: { current: 3, total: 12 } });
        return;
      }
      this.handlers.get(name)?.forEach((handler) => handler(event as never));
    }
  }

  class PDFViewer {
    private bus: EventBus;
    private scaleValue = "";
    private page = 1;
    constructor({ eventBus }: { eventBus: EventBus }) {
      this.bus = eventBus;
    }
    setDocument(next: unknown) {
      if (next) queueMicrotask(() => this.bus.dispatch("pagesinit", {}));
    }
    get currentScaleValue() {
      return this.scaleValue;
    }
    set currentScaleValue(value: string) {
      this.scaleValue = value;
      this.bus.dispatch("scalechanging", { scale: Number(value) || 1 });
    }
    get currentPageNumber() {
      return this.page;
    }
    set currentPageNumber(value: number) {
      this.page = value;
      this.bus.dispatch("pagechanging", { pageNumber: value });
    }
  }

  class PDFLinkService {
    setViewer() {}
    setDocument() {}
  }
  class PDFFindController {}

  const lib = {
    pdfjs: {
      AnnotationMode: { ENABLE: 1 },
      AnnotationEditorType: { DISABLE: -1 },
      getDocument: (params: Record<string, unknown>) => {
        log.params.push(params);
        const promise = failWith
          ? Promise.reject(Object.assign(new Error(failWith), { name: failWith }))
          : Promise.resolve(doc);
        promise.catch(() => {});
        return { promise, destroy: async () => { log.destroyed += 1; } };
      },
    },
    viewer: { EventBus, PDFViewer, PDFLinkService, PDFFindController, LinkTarget: { BLANK: 2 } },
  };

  return { lib, log };
}
