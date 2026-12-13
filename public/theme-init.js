(function () {
  try {
    var choice = window.localStorage.getItem('rootbook.theme')
    if (choice === 'light' || choice === 'dark') document.documentElement.dataset.theme = choice
  } catch (error) {
    // Storage is unavailable: keep following the system.
    void error
  }
})()
