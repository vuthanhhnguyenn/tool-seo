"use client";

import { useEffect, useState } from "react";
import { trackWait } from "../_utils/article-form";

export function ArticleWait({ step }: { step: string }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => trackWait(Date.now(), setSeconds), []);

  return (
    <p className="text-sm text-muted">
      <span role="status">{step}</span>
      <span>{" · "}{seconds} giây</span>
    </p>
  );
}
