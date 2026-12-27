import { onBeforeUnmount, onMounted } from "vue";

// Calls `draw` when a box on the page gets another size. The window is not the only reason: the menu beside the page comes
// late and can be folded. For what works out its own size once and does not follow by itself, such as a chart or a terminal.
//   const box = ref(null);   // ref="box" in the template
//   useBoxSize(box, () => chart.resize());
export function useBoxSize(box, draw) {
  const watcher = new ResizeObserver(() => draw());
  onMounted(() => watcher.observe(box.value));
  onBeforeUnmount(() => watcher.disconnect());
}

// The same for a chart of echarts, whose title gets letters as large as those of the page
export function useChartSize(box, chart) {
  useBoxSize(box, () => {
    chart.value?.resize();
    chart.value?.setOption({ title: { textStyle: { fontSize: parseFloat(getComputedStyle(box.value).fontSize) } } });
  });
}
