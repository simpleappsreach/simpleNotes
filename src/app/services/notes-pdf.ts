import { jsPDF } from 'jspdf';

import type { Note, NoteItem, NoteType } from './sqlite';

const PAGE_MARGIN = 15;
const CARD_PADDING = 4;
const CARD_BOTTOM_PADDING = 3;
const CONTENT_LINE_HEIGHT = 6.5;
const CARD_WIDTH = 180;
const NOTE_GAP = 9;
const CREATED_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const TYPE_STYLES: Record<
  NoteType,
  { label: string; background: [number, number, number]; text: [number, number, number] }
> = {
  text: { label: 'TEXT', background: [219, 234, 254], text: [29, 78, 216] },
  list: { label: 'LIST', background: [209, 250, 229], text: [4, 120, 87] },
  checklist: { label: 'CHECKLIST', background: [255, 237, 213], text: [154, 52, 18] },
};

export async function downloadNotesPdf(notes: readonly Note[], requestedName: string): Promise<void> {
  const baseName = sanitizePdfName(requestedName);
  if (!baseName) {
    throw new Error('The PDF name does not contain any valid filename characters.');
  }

  const pdf = createNotesPdf(notes);
  await pdf.save(`${baseName}.pdf`, { returnPromise: true });
}

export function createNotesPdf(notes: readonly Note[]): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageHeight = pdf.internal.pageSize.getHeight();
  const pageBottom = pageHeight - PAGE_MARGIN;
  const cardX = PAGE_MARGIN;
  const cardRight = cardX + CARD_WIDTH;
  const contentX = cardX + CARD_PADDING;
  const contentRight = cardRight - CARD_PADDING;
  const contentWidth = contentRight - contentX;
  const listNumberX = contentX;
  const listItemX = contentX + 23;
  const listTextWidth = contentRight - listItemX;

  let y = PAGE_MARGIN;
  let segmentTop = y;
  let segmentOpen = false;
  let currentNote: Note | undefined;

  const closeSegment = (bottom: number): void => {
    if (!segmentOpen) {
      return;
    }

    pdf.setDrawColor(220, 220, 220);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(cardX, segmentTop, CARD_WIDTH, Math.max(12, bottom - segmentTop), 4, 4, 'S');
    segmentOpen = false;
  };

  const drawContinuationHeading = (): void => {
    if (!currentNote) {
      return;
    }

    segmentTop = y;
    segmentOpen = true;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(75, 85, 99);
    const title = pdf.splitTextToSize(`${currentNote.title} (continued)`, contentWidth);
    pdf.text(title, contentX, y + 5);
    y += Math.max(9, title.length * 5 + 3);
    pdf.setDrawColor(232, 232, 232);
    pdf.line(contentX, y, contentRight, y);
    y += 5;
  };

  const addPage = (isContinuation: boolean): void => {
    closeSegment(pageBottom);
    pdf.addPage();
    y = PAGE_MARGIN;
    if (isContinuation) {
      drawContinuationHeading();
    }
  };

  const ensureSpace = (height: number, repeat?: () => void): void => {
    if (y + height <= pageBottom) {
      return;
    }

    addPage(true);
    repeat?.();
  };

  const drawCardHeading = (note: Note): void => {
    currentNote = note;
    const titleLines = pdf.splitTextToSize(note.title || 'Untitled', contentWidth - 34);
    const estimatedHeight = titleLines.length * 7.5 + 20;
    if (y + estimatedHeight > pageBottom) {
      addPage(false);
    }

    segmentTop = y;
    segmentOpen = true;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(26, 26, 26);
    pdf.text(titleLines, contentX, y + 7);

    const typeStyle = TYPE_STYLES[note.type];
    const badgeWidth = pdf.getTextWidth(typeStyle.label) + 8;
    const badgeY = y + 2.5;
    pdf.setFillColor(...typeStyle.background);
    pdf.roundedRect(contentRight - badgeWidth, badgeY, badgeWidth, 6, 3, 3, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...typeStyle.text);
    pdf.text(typeStyle.label, contentRight - badgeWidth / 2, badgeY + 4, { align: 'center' });

    y += Math.max(10, titleLines.length * 7.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(100, 100, 100);
    pdf.text(`Created: ${formatCreatedDate(note)}`, contentX, y + 3);
    y += 8;
    pdf.setDrawColor(232, 232, 232);
    pdf.line(contentX, y, contentRight, y);
    y += 4;
  };

  const drawListHeader = (): void => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(30, 30, 30);
    pdf.text('#', listNumberX, y + 4);
    pdf.text('Item', listItemX, y + 4);
    y += 8;
    pdf.setDrawColor(232, 232, 232);
    pdf.line(contentX, y, contentRight, y);
    y += 3;
  };

  const drawTextNote = (note: Note): void => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.setTextColor(35, 35, 35);
    const paragraphs = (note.content ?? '').split(/\r?\n/);

    paragraphs.forEach((paragraph, index) => {
      if (!paragraph.trim()) {
        if (index < paragraphs.length - 1) {
          y += 3;
        }
        return;
      }

      const lines = pdf.splitTextToSize(paragraph, contentWidth);
      for (const line of lines) {
        ensureSpace(CONTENT_LINE_HEIGHT);
        pdf.text(line, contentX, y + 4);
        y += CONTENT_LINE_HEIGHT;
      }
      if (index < paragraphs.length - 1 && paragraphs[index + 1].trim()) {
        y += 2;
      }
    });
  };

  const drawListNote = (note: Note): void => {
    drawListHeader();
    const items = note.items ?? [];

    items.forEach((item, index) => {
      drawListItem(item, index + 1, index < items.length - 1);
    });

    function drawListItem(item: NoteItem, itemNumber: number, hasNextItem: boolean): void {
      const itemLines: string[] = pdf.splitTextToSize(item.text ?? '', listTextWidth);
      const lineCount = Math.max(1, itemLines.length);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      pdf.setTextColor(35, 35, 35);
      for (let lineIndex = 0; lineIndex < lineCount; lineIndex++) {
        ensureSpace(CONTENT_LINE_HEIGHT, drawListHeader);
        if (lineIndex === 0) {
          pdf.text(String(itemNumber), listNumberX, y + 4);
        }
        const itemLine = itemLines[lineIndex];
        if (itemLine) {
          pdf.text(itemLine, listItemX, y + 4);
        }
        y += CONTENT_LINE_HEIGHT;
      }
      if (hasNextItem) {
        pdf.setDrawColor(232, 232, 232);
        pdf.line(contentX, y, contentRight, y);
        y += 2;
      }
    }
  };

  const drawChecklistNote = (note: Note): void => {
    const items = (note.items ?? []).filter((item) => item.text.trim());
    const textX = contentX + 7;
    const textWidth = contentRight - textX;

    items.forEach((item, itemIndex) => {
      const lines: string[] = pdf.splitTextToSize(item.text, textWidth);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(11);
      const rowHeight = lines.length * CONTENT_LINE_HEIGHT;
      const maxRowHeight = pageBottom - PAGE_MARGIN - 14;

      if (rowHeight <= maxRowHeight) {
        ensureSpace(rowHeight);
        const textBlockHeight = (lines.length - 1) * CONTENT_LINE_HEIGHT + 4;
        const textTop = y + (rowHeight - textBlockHeight) / 2;
        drawCheckbox(pdf, contentX + 1, y + (rowHeight - 3.2) / 2, item.checked === true);
        lines.forEach((line, index) => {
          pdf.setTextColor(35, 35, 35);
          pdf.text(line, textX, textTop + 3.2 + index * CONTENT_LINE_HEIGHT);
        });
        y += rowHeight;
      } else {
        ensureSpace(CONTENT_LINE_HEIGHT);
        const firstPageLineCount = Math.max(
          1,
          Math.min(lines.length, Math.floor((pageBottom - y) / CONTENT_LINE_HEIGHT)),
        );
        drawCheckbox(
          pdf,
          contentX + 1,
          y + (firstPageLineCount * CONTENT_LINE_HEIGHT - 3.2) / 2,
          item.checked === true,
        );
        lines.forEach((line) => {
          ensureSpace(CONTENT_LINE_HEIGHT);
          pdf.setTextColor(35, 35, 35);
          pdf.text(line, textX, y + 4);
          y += CONTENT_LINE_HEIGHT;
        });
      }
      if (itemIndex < items.length - 1) {
        y += 1.5;
      }
    });

    ensureSpace(14);
    y += 2;
    pdf.setDrawColor(232, 232, 232);
    pdf.line(contentX, y, contentRight, y);
    y += 7;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(100, 100, 100);
    pdf.text('Completed', contentX, y);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.setTextColor(35, 35, 35);
    const completedCount = items.filter((item) => item.checked).length;
    pdf.text(`${completedCount} of ${items.length}`, contentRight, y, { align: 'right' });
    y += 2;
  };

  for (const note of notes) {
    drawCardHeading(note);
    if (note.type === 'text') {
      drawTextNote(note);
    } else if (note.type === 'list') {
      drawListNote(note);
    } else {
      drawChecklistNote(note);
    }

    closeSegment(y + CARD_BOTTOM_PADDING);
    y += NOTE_GAP;
  }

  return pdf;
}

function drawCheckbox(pdf: jsPDF, x: number, y: number, checked: boolean): void {
  pdf.setLineWidth(0.4);
  if (checked) {
    pdf.setDrawColor(5, 150, 105);
  } else {
    pdf.setDrawColor(120, 120, 120);
  }
  pdf.roundedRect(x, y, 3.2, 3.2, 0.6, 0.6, 'S');
  if (checked) {
    pdf.setLineWidth(0.55);
    pdf.line(x + 0.7, y + 1.7, x + 1.35, y + 2.35);
    pdf.line(x + 1.35, y + 2.35, x + 2.6, y + 0.85);
  }
}

function formatCreatedDate(note: Note): string {
  const parsedDate = note.createdAt ? new Date(note.createdAt) : undefined;
  const date =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate
      : note.id !== undefined
        ? new Date(note.id)
        : undefined;

  if (!date || Number.isNaN(date.getTime())) {
    return 'Unknown date';
  }

  return CREATED_DATE_FORMATTER.format(date);
}

function sanitizePdfName(name: string): string {
  return [...name.trim()]
    .map((character) => (/[<>:"/\\|?*]/.test(character) || character.charCodeAt(0) < 32 ? '_' : character))
    .join('')
    .replace(/\.pdf$/i, '')
    .replace(/[. ]+$/g, '')
    .trim();
}
