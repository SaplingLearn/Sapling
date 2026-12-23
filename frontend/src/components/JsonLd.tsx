import { serializeJsonLd, type JsonLdDocument } from '@/lib/seo';

/**
 * Structured data for search engines: one schema.org document as a JSON-LD
 * script. A data block, not code: the browser never runs it. Build `data` with
 * the helpers in `lib/seo.ts`, which is also where the escaping is explained.
 */
export function JsonLd({ data }: { data: JsonLdDocument }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
