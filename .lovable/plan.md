# Hover effects for Amazon photos and "Buy on Amazon" buttons (CandlesGuide)

## The effects
- **Amazon product photos:** when you hover over a photo, it smoothly grows to 105%, then shrinks back when you move away.
- **"Buy on Amazon" buttons:** these copy the pink "Browse Gift Guides" button on Browens Gifts, which I measured live. On hover, the button:
  - lifts up 2px,
  - gets a soft shadow underneath,
  - turns a little darker.
  
  All of this happens in 0.15 seconds. Your buttons keep their current colours. Only the darker shade on hover is new.
- On phones, where there's no hover, nothing changes.

## How it gets applied
I'll add a short piece of style code once, for the whole site, in WordPress under Appearance → Customize → Additional CSS. That way it covers every post with Amazon photos or buttons, including future ones, and the post text stays untouched.
- If I can't save it there from here, I'll give you the exact code to paste in (one copy-paste, about 30 seconds).
- I won't edit any post content for this.

## Check
I'll open the Bath & Body Works post in a browser, hover over a photo and a button, and confirm both effects work. I'll also check that nothing else on the page changed.

## Technical details
```text
.entry-content img[src*="media-amazon.com"],
.entry-content img[data-src*="media-amazon.com"] { transition: transform .3s ease; }
.entry-content a:hover > img[src*="media-amazon.com"] { transform: scale(1.05); }
.entry-content a.amzbutton { transition: transform .15s, box-shadow .15s, filter .15s; display:inline-block; }
.entry-content a.amzbutton:hover { transform: translateY(-2px);
  box-shadow: 0 15px 25px -7px rgba(0,0,0,.1); filter: brightness(.88); }
```
- `filter: brightness` darkens whatever colour each button already has. On Browens Gifts, the button changes from #FE2793 to #D61479, about 12% darker.
- Saving it: try the REST API `custom_css` post for the active theme (Kadence). If that's blocked, hand over the snippet to paste.
- The photo frames are already set to `overflow: visible`, so the grown photo won't be clipped. I'll confirm this in the check.
