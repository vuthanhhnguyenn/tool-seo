import { outcomeOf, subjectOf } from './step-detail';

describe('subjectOf', () => {
  it('names the keyword, the search or the number', () => {
    expect(subjectOf({ body: { seeds: ['hộp carton', 'thùng'] } })).toBe(
      'hộp carton, thùng',
    );
    expect(subjectOf({ q: 'màng PE', limit: 20 })).toBe('màng PE');
    expect(subjectOf({ id: 52 })).toBe('Số 52');
    expect(subjectOf({})).toBeUndefined();
    expect(subjectOf({ q: 'x'.repeat(200) })).toHaveLength(90);
  });
});

describe('outcomeOf', () => {
  it('follows a run that was started, but not one that already existed', () => {
    const input = { body: { seeds: ['hộp carton lạnh'], groupId: 1 } };
    expect(
      outcomeOf('research_create', input, { runId: 52, jobId: 'a' }),
    ).toEqual({
      detail: 'hộp carton lạnh, lượt 52',
      run: { type: 'keywords', id: 52 },
    });
    expect(outcomeOf('research_create', input, { similarRunId: 40 })).toEqual({
      detail: 'Đã có lượt 40 gần giống',
    });
    expect(
      outcomeOf('research_rerun', { id: 7 }, { runId: 7, jobId: 'a' }).run,
    ).toEqual({ type: 'keywords', id: 7 });
    expect(
      outcomeOf('competitors_search', { id: 9 }, { jobId: 'b' }).run,
    ).toEqual({ type: 'competitors', id: 9, jobId: 'b' });
  });

  it('says how far a run is, then what it holds', () => {
    const run = { seeds: ['màng PE'], status: 'filtering', progress: 45 };
    expect(outcomeOf('research_get', { id: 52 }, { run }).detail).toBe(
      'Lượt 52 "màng PE": đang chạy 45%',
    );
    expect(
      outcomeOf(
        'research_get',
        { id: 52 },
        { run: { ...run, status: 'done' }, keywords: [1, 2], clusters: [1] },
      ).detail,
    ).toBe('Lượt 52 "màng PE": 2 từ khóa, 1 cụm');
    expect(
      outcomeOf(
        'jobs_get',
        { jobId: 'a' },
        { state: 'active', progress: 40, label: 'Đang đọc trang' },
      ).detail,
    ).toBe('Đang đọc trang, 40%');
  });

  it('counts lists and stays silent when there is nothing to say', () => {
    expect(outcomeOf('research_list', {}, { total: 1047, items: [] })).toEqual({
      detail: '1.047 mục',
    });
    expect(outcomeOf('catalog_groups', {}, [1, 2, 3]).detail).toBe('3 mục');
    expect(outcomeOf('settings', {}, null)).toEqual({});
  });
});
