ẢNH SẢN PHẨM ZORRO

Các thư mục cho 22 mẫu đã được tạo sẵn trong public/products/.
Mở đúng thư mục của mẫu và import hai ảnh:
  front.png = mặt trước
  back.png  = mặt sau

Cũng chấp nhận .jpg, .jpeg, .webp. Mỗi mặt dùng một tệp có tên front
hoặc back. Dùng đúng ảnh thật của sản phẩm.

Ví dụ Z91328C:
  public/products/z91328c/front.png
  public/products/z91328c/back.png

Khi xuất bản, nội dung public/ được đưa ra thư mục gốc của website.
Ảnh ví dụ trên có URL /products/z91328c/front.png và
/products/z91328c/back.png, được dùng cho cả trang Sản phẩm và trang
Khắc riêng /san-pham/z91328c/.

IMPORT QUA GITHUB, KHÔNG CẦN SỬA MÃ

1. Mở kho anthony2704/custom-engraving-studio trên GitHub.
2. Vào public/products rồi mở đúng thư mục sản phẩm bên dưới.
3. Chọn Add file > Upload files, tải front.png và back.png vào thư mục đó.
4. Bấm Commit changes. Đợi workflow Deploy to Cloudflare Pages màu xanh.
5. Tải lại trang Sản phẩm hoặc trang Khắc riêng của mẫu để xem ảnh mới.

Có thể import trực tiếp vào cùng đường dẫn trong thư mục dự án trên máy,
sau đó commit/push lên GitHub. Tệp .gitkeep chỉ để giữ thư mục trống;
bạn có thể giữ nguyên khi thêm ảnh.

TÊN THƯ MỤC CHO 22 MẪU

z91820         — Zorro Z91820
z92070         — Zorro Z92070
z-ls011b       — Zorro Z-LS011B
z91771b        — Zorro Z91771B
z8267b         — Zorro Z8267B
z6007a         — Zorro Z6007A
z6007b         — Zorro Z6007B
z91328c        — Zorro Z91328C
z91770b        — Zorro Z91770B
z91006b        — Zorro Z91006B
z8391          — Zorro Z8391
z91329b        — Zorro Z91329B
armor-22mm     — ZR Armor Dày 2.2mm
dong-coi       — ZR Đồng Cối
z9610a-0       — Zorro Z9610A-0
z9978b         — Zorro Z9978B
z8268b         — Zorro Z8268B
z8265b         — Zorro Z8265B
vang-tron      — Vàng Trơn Zorro
bac-tron       — Bạc Trơn Zorro
dong-do-copper — Đồng Đỏ Copper
zc5-slim       — ZC5-Slim

CẤU HÌNH TÙY CHỌN TRONG products.js

Để website tự nhận ảnh import, giữ images.front và images.back là ''.
Nếu các trường đó đã có URL, URL sẽ được ưu tiên. Đường dẫn nội bộ bắt
đầu bằng /products/<id>/, không có tiền tố /public/.

Mỗi mẫu có trang /san-pham/<id>/ và bản nháp thiết kế riêng.
editor.imageFit:'contain' giữ nguyên tỉ lệ ảnh. Khi cần giới hạn vùng
khắc, có thể thêm editor.bounds:{x,y,width,height} theo canvas 900x1350,
hoặc editor.bounds:{front:{x,y,width,height},back:{x,y,width,height}}.

Để viền bám đúng mặt sản phẩm sau khi bỏ lề trắng, dùng
editor.engravingArea:{front:{x,y,width,height,radius},back:{...}}.
x, y, width, height là tỉ lệ 0–1 trên ẢNH GỐC; radius là tỉ lệ theo
cạnh ngắn hơn của ảnh gốc. Z91328C đã được căn riêng cho hai ảnh hiện có.
Nếu thay ảnh có bố cục khác, cần căn lại các tỉ lệ này trong products.js.
Viền chỉ hiện khi chỉnh sửa, không xuất hiện trong ảnh PNG gửi hoặc tải về.
