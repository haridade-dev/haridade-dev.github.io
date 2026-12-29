/** /test — bare aads iframe page. */

export const testPage = {
  title: 'Test',
  description: 'Test page.',
  robots: 'noindex', // internal page, absent from nav

  render() {
    return `
      <div class="flex items-center justify-center py-10 sm:py-16">
        <iframe data-aa="2059298" src="//ad.a-ads.com/2059298?size=300x250" style="width:300px; height:250px; border:0px; padding:0; overflow:hidden; background-color: transparent;"></iframe>
      </div>
    `;
  },
};
