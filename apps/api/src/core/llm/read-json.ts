import { LlmError } from './llm.type';

/**
 * A wrong base URL often answers 200 with a web page. Reported as an HTTP failure,
 * it lets the next model take over instead of ending the whole job.
 */
export async function readJson<T>(res: Response, name: string): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new LlmError(
      'HTTP',
      `${name}: máy chủ AI không trả về JSON, hãy kiểm tra Base URL`,
    );
  }
}
