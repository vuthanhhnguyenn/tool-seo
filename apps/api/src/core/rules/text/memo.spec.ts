import { memoByText } from './memo';

it('runs once per text and starts over when full', () => {
  const fn = jest.fn((text: string) => text.length);
  const memo = memoByText(fn, 2);
  expect([memo('a'), memo('a'), memo('bb')]).toEqual([1, 1, 2]);
  expect(fn).toHaveBeenCalledTimes(2);
  memo('ccc');
  memo('a');
  expect(fn).toHaveBeenCalledTimes(4);
});
