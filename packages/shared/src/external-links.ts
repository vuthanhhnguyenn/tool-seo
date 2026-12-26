/**
 * Pages outside the website an article may link to: known, stable and not a competitor.
 * Never Wikipedia: it may be read for facts, but no article links to it.
 * The Writer reads the same list from apps/writer/writer/external-links.json; a test keeps the two equal.
 */
export const EXTERNAL_LINKS: { title: string; url: string }[] = [
  { title: "Hướng dẫn thử nghiệm vận chuyển bao bì của ISTA", url: "https://ista.org/docs/2020_ISTA_Guidelines.pdf" },
  { title: "Khả năng tái chế thùng carton, tài liệu của FEFCO", url: "https://www.fefco.org/download/file/fid/3410" },
];
