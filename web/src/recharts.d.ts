/** recharts' own functions that measure labels, which its index leaves out (src/components/ui/chart.tsx clears the sizes
 *  they keep). recharts ships their types apart from the file that is bundled; the version is pinned in package.json,
 *  and the build stops if a later one moves the file. */
declare module "recharts/es6/util/DOMUtils" {
  export { clearStringCache } from "recharts/types/util/DOMUtils"
}
