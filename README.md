# 5 Phút Tiếng Anh

Website học tiếng Anh 5–10 phút mỗi ngày: từ vựng, mẫu câu và hội thoại giao tiếp **đường phố** và **văn phòng**.
Đây là trang tĩnh (HTML/CSS/JS thuần), không cần cài đặt hay build, chạy được ngay trên GitHub Pages.

## Tính năng
- **Bài học mỗi ngày** (chọn 5 hoặc 10 phút): từ mới (flashcard), mẫu câu, 1 hội thoại, bài kiểm tra nhanh.
- **Ôn tập ngắt quãng**: từ trả lời đúng sẽ được hỏi lại sau 1 → 2 → 4 → 7 → 15 → 30 ngày; trả lời sai sẽ quay lại ôn từ ngày mai.
- **Phát âm** bằng giọng đọc có sẵn của trình duyệt (Web Speech API), chỉnh được tốc độ và giọng.
- **Chuỗi ngày học**, lịch 5 tuần, thống kê số từ đã học và đã thuộc.
- Tiến độ lưu trong `localStorage` của trình duyệt; có nút xuất/nhập file JSON để chuyển sang máy khác.
- Giao diện tối ưu cho điện thoại.

## Cấu trúc
```
index.html   – khung trang
style.css    – giao diện
app.js       – logic (bài học, ôn tập, kiểm tra, phát âm)
data.js      – dữ liệu: từ vựng, mẫu câu, hội thoại  ← sửa file này để thêm nội dung
```

## Đưa lên GitHub Pages
1. Tạo repository mới trên GitHub (ví dụ `hoc-tieng-anh`), chọn **Public**.
2. Upload 4 file `index.html`, `style.css`, `app.js`, `data.js` (và README này) vào thư mục gốc của repo.
   - Trên web: **Add file → Upload files**, kéo thả file, bấm **Commit changes**.
   - Hoặc dùng git:
     ```bash
     git init
     git add .
     git commit -m "Trang học tiếng Anh 5 phút"
     git branch -M main
     git remote add origin https://github.com/<tên-bạn>/hoc-tieng-anh.git
     git push -u origin main
     ```
3. Vào **Settings → Pages**, ở mục **Build and deployment** chọn *Source: Deploy from a branch*, branch `main`, thư mục `/ (root)`, bấm **Save**.
4. Đợi 1–2 phút, trang sẽ có ở `https://<tên-bạn>.github.io/hoc-tieng-anh/`.

## Thêm nội dung
Mở `data.js`:

- **Từ vựng**: thêm một dòng vào `RAW_VOCAB`
  ```js
  ["deadline", "n", "hạn chót", "The deadline is Friday.", "Hạn chót là thứ Sáu.", "office"],
  ```
  Thứ tự: từ, loại từ, nghĩa, câu ví dụ, dịch câu ví dụ, chủ đề (`office` hoặc `street`).
  Không đặt hai từ trùng nhau (từ được dùng làm mã để lưu tiến độ).
- **Mẫu câu**: thêm vào `RAW_PHRASES`: `[nhóm, tình huống, câu tiếng Anh, nghĩa]`, nhóm là `street`, `office` hoặc `casual`.
  Nên thêm câu mới vào **cuối** danh sách, vì tiến độ mẫu câu được lưu theo vị trí.
- **Hội thoại**: thêm object vào `RAW_DIALOGUES` với `id` mới (ví dụ `"d13"`).

## Ghi chú
- Phát âm hoạt động tốt nhất trên Chrome, Edge và Safari. Trên điện thoại, giọng đọc phụ thuộc vào giọng tiếng Anh đã cài trong máy.
- Dữ liệu học nằm trên từng trình duyệt; xóa dữ liệu trình duyệt sẽ mất tiến độ. Hãy dùng nút **Xuất tiến độ** để sao lưu.
- Phím tắt trên máy tính: `Space` lật thẻ, `←` `→` chuyển thẻ, `1`–`4` chọn đáp án, `Enter` sang câu tiếp.
