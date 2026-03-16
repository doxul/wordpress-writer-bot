

## Plan: Add Mobile-Responsive CSS to Listicle Template

### What Changes

**Single file: `supabase/functions/generate-post/index.ts`**

1. **Add CSS classes** to the product block HTML (lines 1210-1212):
   - `class="product-block-flex"` on the flex container div
   - `class="product-img-col"` on the image div  
   - `class="product-desc-col"` on the description div

2. **Prepend a `<style>` block** to the listicle content (line 1235) with the mobile media query:
```css
@media (max-width: 768px) {
  .product-block-flex { flex-direction: column !important; }
  .product-block-flex .product-img-col {
    flex: 0 0 100% !important;
    max-width: 60%;
    margin: 0 auto 15px auto !important;
  }
  .product-block-flex .product-desc-col { flex: 0 0 100% !important; }
  .amzbutton {
    display: block !important;
    width: 100% !important;
    box-sizing: border-box !important;
    text-align: center !important;
  }
}
```

No other changes. This only affects future generated listicle posts.

