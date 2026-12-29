/*
* Greedy Navigation
*
* http://codepen.io/lukejacksonn/pen/PwmwWV
*
*/

var $nav = $('#site-nav');
var $btn = $('#site-nav button');
var $vlinks = $('#site-nav .visible-links');
var $hlinks = $('#site-nav .hidden-links');

var navItems = $vlinks.children().get(); // the name first, then the pages in order
var navWidth = -1;

// Shows as many items as fit, from the left, and moves the rest behind the
// button. Worked out afresh each time: the original moved one item per resize
// event, so a phone turned sideways, or a window maximised in one step, kept
// items hidden that had room.
function updateNav() {

  var room = $nav.width();

  // Phones report a resize whenever the address bar slides away
  if (room === navWidth) {
    return;
  }
  navWidth = room;

  // Put everything back, at its natural width, to measure it. Moving a link
  // takes the keyboard focus away from it, so remember which one had it
  var focused = document.activeElement;
  $vlinks.append(navItems).css('width', 'max-content');
  var widths = navItems.map(function(item) { return item.getBoundingClientRect().width; });
  $vlinks.css('width', '');

  var used = widths.reduce(function(sum, width) { return sum + width; }, 0);
  var shown = navItems.length;

  if (used > room) {
    room -= $btn.outerWidth() + 14; // the button and a gap
    used = widths[0];
    shown = 1;
    while (shown < widths.length && used + widths[shown] <= room) {
      used += widths[shown];
      shown += 1;
    }
    $hlinks.append(navItems.slice(shown));
  }

  // No button when nothing is hidden
  $btn.toggleClass('hidden', shown === navItems.length);
  if (shown === navItems.length) {
    $hlinks.addClass('hidden');
    $btn.removeClass('close');
  }

  if (focused !== document.activeElement && $nav[0].contains(focused)) {
    focused.focus({ preventScroll: true });
  }

}

// Window listeners

$(window).resize(function() {
  updateNav();
});

$btn.on('click', function() {
  $hlinks.toggleClass('hidden');
  $(this).toggleClass('close');
});

updateNav();

// Again when the text itself changes size, as with "Zoom Text Only" in Firefox
if (window.ResizeObserver) {
  new ResizeObserver(function() {
    navWidth = -1;
    updateNav();
  }).observe(navItems[0].firstElementChild);
}