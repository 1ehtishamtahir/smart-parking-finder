"use client";

import React from "react";

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g);
  return parts.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-[#172B4D]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`")) {
      return (
        <code
          key={i}
          className="rounded bg-[#F1F2F4] border border-[#DCDFE4] px-1 py-0.2 font-mono text-[11px] text-[#172B4D]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("_") && tok.endsWith("_") && tok.length > 2) {
      return (
        <em key={i} className="italic text-[#626F86]">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

/** Safe structured renderer for ParkTwin Markdown decision reports (headings, callouts, tables, lists). */
export function MarkdownReport({ markdown }: { markdown: string }) {
  const lines = markdown.split("\n");
  const blocks: React.ReactNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    if (line.startsWith("### ")) {
      blocks.push(
        <h3 key={`h3-${i}`} className="text-sm font-bold text-[#172B4D] pt-1">
          {renderInline(line.slice(4))}
        </h3>
      );
      i++;
      continue;
    }

    if (line.startsWith("#### ")) {
      blocks.push(
        <h4
          key={`h4-${i}`}
          className="text-xs font-bold uppercase tracking-wide text-[#44546F] pt-2"
        >
          {renderInline(line.slice(5))}
        </h4>
      );
      i++;
      continue;
    }

    if (line.startsWith("> ")) {
      const text = line.slice(2);
      const isAlert = text.toUpperCase().includes("ACCESSIBILITY");
      blocks.push(
        <div
          key={`bq-${i}`}
          className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
            isAlert
              ? "border-[#C9372C] bg-[#FFECEB] text-[#AE2E24]"
              : "border-[#F5CD47] bg-[#FFF7D6] text-[#7F5F01]"
          }`}
        >
          {renderInline(text)}
        </div>
      );
      i++;
      continue;
    }

    if (line.startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const rows = tableLines
        .filter((l) => !/^\|[\s:|-]+\|$/.test(l))
        .map((l) =>
          l
            .slice(1, l.endsWith("|") ? -1 : undefined)
            .split("|")
            .map((c) => c.trim())
        );
      if (rows.length > 0) {
        const [header, ...body] = rows;
        blocks.push(
          <div key={`tbl-${i}`} className="overflow-x-auto rounded-lg border border-[#DCDFE4]">
            <table className="w-full text-xs border-collapse tabular-nums">
              <thead>
                <tr className="bg-[#F7F8F9] border-b border-[#DCDFE4]">
                  {header.map((h, ci) => (
                    <th key={ci} className="px-2.5 py-1.5 text-left font-semibold text-[#44546F]">
                      {renderInline(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri} className="border-b last:border-b-0 border-[#EBECF0] bg-white">
                    {r.map((cell, ci) => (
                      <td key={ci} className="px-2.5 py-1.5 text-[#172B4D]">
                        {renderInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      continue;
    }

    if (line.startsWith("- ")) {
      const listItems: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("- ")) {
        listItems.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-0.5 text-xs text-[#172B4D]">
          {listItems.map((item, li) => (
            <li key={li}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-xs text-[#44546F]">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className="space-y-2">{blocks}</div>;
}
