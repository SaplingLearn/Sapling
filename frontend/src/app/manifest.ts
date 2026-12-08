import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Sapling — learn through conversation',
    short_name: 'Sapling',
    description:
      'Upload your syllabus, slides and notes. Sapling maps what you know in each ' +
      'course, and its tutor and quizzes help you learn the rest yourself.',
    start_url: '/',
    display: 'standalone',
    // --ink-0 / --brand-forest from globals.css.
    background_color: '#faf8f3',
    theme_color: '#445D22',
    icons: [{ src: '/sapling-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
