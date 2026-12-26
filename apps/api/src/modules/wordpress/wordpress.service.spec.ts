import { BadRequestException } from '@nestjs/common';
import { normalizeKeywordKey, normalizeWpOrigin } from './wordpress.service';

describe('WordPress origin & keyword helpers', () => {
  it('normalizes full WP admin URLs to clean lowercase HTTPS origin', () => {
    expect(normalizeWpOrigin('https://XopNoBocHang.com/wp-admin/post.php?x=1')).toBe(
      'https://xopnobochang.com',
    );
    expect(normalizeWpOrigin('hupuna.com/')).toBe('https://hupuna.com');
  });

  it('rejects empty or non-HTTPS URLs', () => {
    expect(() => normalizeWpOrigin('   ')).toThrow(BadRequestException);
    expect(() => normalizeWpOrigin('http://xopnobochang.com')).toThrow(
      BadRequestException,
    );
  });

  it('normalizes focus keywords consistently for duplicate checks', () => {
    expect(normalizeKeywordKey('  Hộp   Carton  3 Lớp ')).toBe(
      'hộp carton 3 lớp',
    );
  });
});
