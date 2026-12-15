/**
 * Helper animasi sidebar.
 *
 * Sidebar berubah lebar 260px <-> 72px. Supaya tidak ada lompatan tinggi baris
 * atau text wrapping selama animasi, label tidak di-unmount: lebarnya dianimasikan
 * ke 0 bersama opacity dan translate kecil, sementara `overflow-hidden` +
 * `whitespace-nowrap` memastikan teks terpotong rapi.
 */
export const SIDEBAR_EASE = 'ease-[cubic-bezier(0.22,1,0.36,1)]';

export function sidebarLabelMotion(hidden: boolean, maxWidth = 'max-w-[190px]'): string {
  return [
    'min-w-0 overflow-hidden whitespace-nowrap',
    'transition-[max-width,opacity,transform] duration-300',
    SIDEBAR_EASE,
    hidden ? 'max-w-0 -translate-x-2 opacity-0' : `${maxWidth} translate-x-0 opacity-100`
  ].join(' ');
}
