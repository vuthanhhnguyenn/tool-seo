import { BadRequestException } from '@nestjs/common';
import type { ClaudeImageType } from '@seo/shared';

export type CliImage = { type: ClaudeImageType; data: string };

/** First bytes of each format, as they look in base64. */
const SIGNATURES: [ClaudeImageType, RegExp][] = [
  ['image/png', /^iVBORw0KGgo/],
  ['image/jpeg', /^\/9j\//],
  ['image/gif', /^R0lGOD[dl]h/],
  ['image/webp', /^UklGR.{7}XRUJQ/],
];

/** The type comes from the file itself: Claude refuses a picture whose type is wrong. */
export const readImages = (images: string[]): CliImage[] =>
  images.map((data) => {
    const type = SIGNATURES.find(([, start]) => start.test(data))?.[0];
    if (!type)
      throw new BadRequestException({
        code: 'BAD_IMAGE',
        message: 'Chỉ gửi được ảnh PNG, JPG, WebP hoặc GIF',
      });
    return { type, data };
  });

/** One user message for `--input-format stream-json`: the pictures first, then the text about them. */
export const messageLine = (prompt: string, images: CliImage[]): string =>
  `${JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [
        ...images.map(({ type, data }) => ({
          type: 'image',
          source: { type: 'base64', media_type: type, data },
        })),
        { type: 'text', text: prompt },
      ],
    },
  })}\n`;
