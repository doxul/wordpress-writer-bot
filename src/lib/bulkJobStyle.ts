// A bulk job keeps the colour and font it was started with, so editing the
// template later (or starting another job with a new colour) never restyles a running job.
const HEX = /^#[0-9a-fA-F]{6}$/;

export function bulkJobStyle(
  template: { themeColor?: string | null; fontFamily?: string | null } | undefined,
  chosenColor: string,
  chosenFont: string,
  allowChoice: boolean,
): { style_color: string | null; style_font: string | null } {
  const templateColor = (template?.themeColor || '').trim();
  const templateFont = (template?.fontFamily || '').trim();
  return {
    style_color: allowChoice && HEX.test(chosenColor) ? chosenColor : HEX.test(templateColor) ? templateColor : null,
    style_font: allowChoice && chosenFont ? chosenFont : templateFont || null,
  };
}
