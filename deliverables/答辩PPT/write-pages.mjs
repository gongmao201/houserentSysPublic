export default async ({ slidep, fs }) => {
  const deck = await slidep.open('房屋租赁管理系统答辩.pptx');
  for (const name of ['11.slide', '12.slide', '13.slide', '14.slide']) {
    const { pageIndex, slideCount } = await deck.page.append({ dslFile: 'slides/' + name });
    const receipt = JSON.stringify({ source: name, pageIndex, slideCount });
    fs.appendFileSync('write-progress.jsonl', receipt + '\n');
    console.log(receipt);
  }
};
