import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { DataSourceAttribution } from "../DataSourceAttribution";

it("says what the returns leave out", () => {
  const { container } = render(<DataSourceAttribution />);
  expect(container).toHaveTextContent("Dividends are not included");
  expect(container).toHaveTextContent("US dollars");
});
