// Shared collection/editor catalog. Keep IDs stable: each one owns its route
// /san-pham/<id>/ and its saved design drafts.
//
// Supply this model's exact front/back HTTPS URLs or root-relative asset paths:
// images:{ front:'/products/z91328c/front.png', back:'/products/z91328c/back.png' }
// Empty or unavailable images show a photo placeholder, never another model.
//
// editor.imageFit='contain' keeps the whole product visible without stretching.
// Optional editor.bounds={x,y,width,height} sets its safe engraving rectangle in
// the editor's 900x1350 canvas coordinates. Different sides may use
// editor.bounds={front:{x,y,width,height},back:{x,y,width,height}}.
// Prefer editor.engravingArea for photographed models: x/y/width/height are
// fractions of the ORIGINAL photo, before white margins are trimmed. Radius
// is a fraction of the photo's smaller dimension. Each face can be calibrated
// independently. The guide and artwork then share the same fitted region.
// Leave bounds unset until actual photos are fitted. Local front/back files in
// public/products/<id>/ are discovered automatically when the URL field is empty.
window.ZORRO_PRODUCTS = [
  { id:'z91820', name:'Zorro Z91820', code:'Z91820', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z92070', name:'Zorro Z92070', code:'Z92070', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z-ls011b', name:'Zorro Z-LS011B', code:'Z-LS011B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z91771b', name:'Zorro Z91771B', code:'Z91771B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z8267b', name:'Zorro Z8267B', code:'Z8267B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z6007a', name:'Zorro Z6007A', code:'Z6007A', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z6007b', name:'Zorro Z6007B', code:'Z6007B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z91328c', name:'Zorro Z91328C', code:'Z91328C', images:{ front:'', back:'' }, editor:{ imageFit:'contain', engravingArea:{
    front:{ x:356 / 1080, y:329 / 1350, width:386 / 1080, height:683 / 1350, radius:16 / 1080 },
    back:{ x:345 / 1080, y:326 / 1350, width:389 / 1080, height:682 / 1350, radius:16 / 1080 }
  } } },
  { id:'z91770b', name:'Zorro Z91770B', code:'Z91770B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z91006b', name:'Zorro Z91006B', code:'Z91006B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z8391', name:'Zorro Z8391', code:'Z8391', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z91329b', name:'Zorro Z91329B', code:'Z91329B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'armor-22mm', name:'ZR Armor Dày 2.2mm', code:'', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'dong-coi', name:'ZR Đồng Cối', code:'', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z9610a-0', name:'Zorro Z9610A-0', code:'Z9610A-0', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z9978b', name:'Zorro Z9978B', code:'Z9978B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z8268b', name:'Zorro Z8268B', code:'Z8268B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'z8265b', name:'Zorro Z8265B', code:'Z8265B', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } },
  { id:'vang-tron', name:'Vàng Trơn Zorro', code:'', images:{ front:'', back:'' }, editor:{ imageFit:'contain',
    engravingArea:{ x:74 / 900, y:74 / 1350, width:752 / 900, height:1197 / 1350, radius:26 / 900 } } },
  { id:'bac-tron', name:'Bạc Trơn Zorro', code:'', images:{ front:'', back:'' }, editor:{ imageFit:'contain',
    engravingArea:{ x:74 / 900, y:74 / 1350, width:752 / 900, height:1197 / 1350, radius:26 / 900 } } },
  { id:'dong-do-copper', name:'Đồng Đỏ Copper', code:'', images:{ front:'', back:'' }, editor:{ imageFit:'contain',
    engravingArea:{ x:74 / 900, y:74 / 1350, width:752 / 900, height:1197 / 1350, radius:26 / 900 } } },
  { id:'zc5-slim', name:'ZC5-Slim', code:'ZC5-Slim', images:{ front:'', back:'' }, editor:{ imageFit:'contain' } }
];
