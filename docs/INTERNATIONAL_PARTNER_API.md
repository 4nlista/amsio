# API đối tác cho amsio.org — Đăng ký quốc tế

Hợp đồng API giữa **Odoo (amsio.io)** và **server amsio.org** (website quốc tế riêng).
Code: `custom_addons/exam_international_registration/controllers/partner_api.py`.

amsio.org tự làm form 7 bước và tự tích hợp **Payoo**; Odoo là nguồn sự thật cho kỳ thi,
giá, đơn và tiền. Odoo **không gọi Payoo**. Luồng amsio.edu.vn (`/exam/register`),
VNPay và trang `/register/international` trên amsio.io **không đổi**.

Mọi thông báo lỗi trả cho amsio.org bằng **tiếng Anh**.

## 1. Bật API và xác thực

Cài đặt › Đăng ký quốc tế › "API đối tác amsio.org" (chỉ Quản trị hệ thống):

| Tham số | Ý nghĩa |
|---|---|
| `exam_intl.partner_api_enabled` | Bật/tắt. Mặc định **tắt** |
| `exam_intl.partner_api_key` | Khoá bí mật. **Không ghi vào mã nguồn, tài liệu hay Git** |
| `exam_intl.partner_order_url` | Mẫu link trang đơn trên amsio.org dùng trong email, ví dụ `https://amsio.org/register/order/{code}?token={token}`. Phải bắt đầu `https://`, chứa `{code}` và `{token}` |
| `exam_intl.payoo_enabled` | Cho phép tạo giao dịch provider `payoo` |

Bật API bắt buộc có khoá và `partner_order_url`.

Mọi request gửi header:

```
Authorization: Bearer <khoá>
Content-Type: application/json
```

| Tình huống | HTTP | `error.code` |
|---|---|---|
| API tắt hoặc chưa có khoá | 503 | `api_unavailable` |
| Thiếu / sai khoá | 401 (kèm `WWW-Authenticate: Bearer`) | `unauthorized` |

Kiểm 503 trước 401. Khoá so bằng `consteq` (so sánh hằng thời gian).

## 2. Định dạng chung

- Tiền tố: `/api/intl/v1`. Request/response JSON UTF-8. Body tối đa 1 MB.
- Ngày giờ ISO 8601 UTC có `Z` (`2026-12-31T16:59:00Z`); ngày thi dạng `YYYY-MM-DD`.
- Lỗi:

```json
{"error": {"code": "validation_error", "message": "The registration data is not valid.",
           "fields": {"guardian.email": "Please enter a valid email address."}}}
```

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `invalid_json` | Body không phải JSON object |
| 401 / 503 | `unauthorized` / `api_unavailable` | xem mục 1 |
| 404 | `order_not_found` | Sai mã đơn **hoặc** sai token (không phân biệt) |
| 409 | `submit_token_conflict`, `duplicate_in_progress`, `provider_reference_conflict` | xem từng endpoint |
| 413 | `payload_too_large` | Body > 1 MB |
| 422 | `validation_error`, `program_not_open`, `payment_unavailable`, `unprocessable` (lỗi nghiệp vụ như chưa có giá) | Dữ liệu/nghiệp vụ không hợp lệ |
| 500 | `internal_error` | Lỗi server (chi tiết chỉ ở log Odoo) |

- Khoá lạ trong body bị **bỏ qua**. Thị trường, giá, tổng tiền, tỷ giá luôn do Odoo quyết định.
- Tiền tham chiếu là đồng tiền của chính sách giá quốc tế (**GIẢ ĐỊNH: USD**), tiền thực thu là VND.
  Mọi response kèm mã đồng tiền (`reference_currency`, `settlement_currency`).

## 3. Endpoint

### GET `/api/intl/v1/programs`

Kỳ thi đang mở đăng ký quốc tế (không gồm kỳ thi `international_hidden`, kỳ thi đã đóng).

```json
{"programs": [{
  "id": 12, "name": "AMSIO 2026", "date_event": "2026-12-20",
  "reg_close": "2026-12-15T16:59:00Z", "exam_mode": "both",
  "international_identity_policy": "optional",
  "international_terms": "<p>…</p>", "international_timezone": "Asia/Ho_Chi_Minh",
  "reference_currency": "USD", "settlement_currency": "VND", "fx_rate": 26000.0,
  "schedules": [{
    "schedule_id": 101, "subject_id": 7, "subject_name": "Mathematics",
    "round_name": "Round 1", "date_start": "2026-12-20T02:00:00Z",
    "date_end": "2026-12-20T03:30:00Z",
    "reference_price": 20.0, "selectable": true
  }, {
    "schedule_id": 102, "subject_id": 8, "subject_name": "Science", "round_name": null,
    "date_start": null, "date_end": null, "reference_price": null, "selectable": false
  }]}]}
```

- `reference_price: null` = "fee being updated": hiển thị nhưng **không cho chọn**.
- Giá tính theo **môn**; một môn có nhiều vòng chỉ tính một lần.
- `exam_mode`: `online` / `offline` / `both`. Với `both`, mỗi môn chọn phải có `subject_modes`.
- `international_terms` là HTML đã sanitize (bản en_GB nếu có).

### GET `/api/intl/v1/countries`

```json
{"countries": [{"id": 242, "name": "Singapore", "code": "SG"}]}
```

`id` dùng cho mọi field `*country_id`.

### POST `/api/intl/v1/quote`

Báo giá, **không ghi gì vào DB**. Dùng đúng `_quote` của form.

```json
{"program_id": 12, "candidates": [{"schedule_ids": [101]}, {"schedule_ids": [101, 103]}]}
```

```json
{"program_id": 12, "reference_currency": "USD", "settlement_currency": "VND",
 "reference_total": 50.0, "settlement_total": 1300000.0, "fx_rate": 26000.0,
 "candidates": [{
   "schedule_ids": [101],
   "subjects": [{"subject_id": 7, "name": "Mathematics",
                 "reference_price": 20.0, "settlement_price": 520000.0}],
   "subject_count": 1, "reference_gross": 20.0, "reference_discount": 0.0,
   "reference_total": 20.0, "settlement_discount": 0.0, "settlement_total": 520000.0}]}
```

Lỗi 422: `program_not_open`; `validation_error` với `fields["candidates[i].schedule_ids"]`
khi môn không mở / chưa có giá.

### POST `/api/intl/v1/orders`

Tạo đơn (dùng `_create_order`: cấp mã đơn, snapshot giá, chống trùng). Gửi email xác nhận
cho phụ huynh với link theo `partner_order_url`. Lỗi gửi mail **không** làm mất đơn.

```json
{
  "submit_token": "u3X9kQ0pLm2vN8aRtY7sWc41",
  "program_id": 12, "lang": "en",
  "guardian": {"name": "Tan Mei Ling", "email": "mei.ling@example.sg", "phone": "+65 9123 4567",
               "country_id": 242, "relationship": "mother", "consent": true},
  "candidates": [{
    "name": "Lim Wei Jie", "gender": "male", "birthdate": "2015-03-14",
    "grade": "5", "school": "Raffles Primary", "school_country_id": 242, "school_city": "Singapore",
    "nationality_country_id": 242, "residence_country_id": 242, "country_id": 242,
    "street": "10 Orchard Road", "street2": "#05-01", "city": "Singapore",
    "state_name": "", "zip_code": "238841",
    "identity_type": "passport", "identity_number": "K1234567A", "identity_issuing_country_id": 242,
    "cert_same_address": true,
    "schedule_ids": [101], "subject_modes": {"101": "online"}}]
}
```

- `submit_token`: 16–128 ký tự `[A-Za-z0-9_-]`, **do amsio.org sinh ngẫu nhiên**, mỗi đơn một token.
  Là khoá chống trùng.
- `lang`: `en` (mặc định) hoặc `vi`; quyết định ngôn ngữ email.

Response `201` (tạo mới) hoặc `200` (token đã có đơn):

```json
{"order_code": "INTT202612110001", "access_token": "…", "payment_state": "unpaid",
 "amount_due_vnd": 520000, "reference_total": 20.0, "reference_currency": "USD",
 "settlement_total": 520000.0, "settlement_currency": "VND", "fx_rate": 26000.0,
 "created": true, "duplicate": false}
```

- **Idempotent**: gửi lại cùng `submit_token` → `200`, cùng `order_code`, `created:false`, `duplicate:true`
  (kể cả khi kỳ thi đã đóng sau đó, và bỏ qua nội dung body mới).
- `access_token` là bí mật của đơn: amsio.org lưu, dùng cho các endpoint dưới và link email.
- `409 submit_token_conflict`: token đã gắn với đơn của kênh khác (không trả đơn đó).
  `409 duplicate_in_progress`: request song song đang tạo, thử lại cùng token.
- `422 validation_error`: `fields` dùng khoá phẳng: `guardian.<field>` và
  `candidates[<i>].<field>`, ví dụ `guardian.email`, `candidates[1].name`.
  Kiểu sai (không phải chuỗi, `consent` khác JSON `true`…) cũng báo ở đây.
  Không tạo bản ghi nào khi có lỗi.

#### Danh sách field

Guardian (`_validate_guardian`):

| Field | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `name` | string | có | họ tên, ký tự hợp lệ |
| `email` | string | có | |
| `phone` | string | không | dạng quốc tế `+65 9123 4567` |
| `country_id` | int | có | id từ `/countries` |
| `relationship` | string | có | `mother` `father` `guardian` `teacher` `self` `other` |
| `consent` | boolean | có | phải đúng `true` |

Candidate (`_validate_candidate`, `_candidate_vals`):

| Field | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `name` | string | có | |
| `gender` | string | không | `male` / `female` |
| `birthdate` | string | có | `YYYY-MM-DD`, ≥ năm 1990, không ở tương lai |
| `grade` | string/int | có | |
| `school` | string | có | |
| `school_country_id`, `school_city` | int, string | không | |
| `nationality_country_id` | int | có | |
| `residence_country_id` | int | có | |
| `country_id` | int | có | quốc gia của địa chỉ |
| `street` | string | có | |
| `street2`, `state_name`, `zip_code` | string | không | |
| `city` | string | có | |
| `identity_type` | string | tuỳ `international_identity_policy` | giá trị của `exam.candidate.identity_type` (ví dụ `passport`, `none`) |
| `identity_number` | string | khi `identity_policy = required` hoặc có loại giấy tờ | hộ chiếu 5–20 chữ/số |
| `identity_issuing_country_id` | int | không | |
| `cert_same_address` | boolean | không (mặc định `true`) | `false` → bắt buộc `cert_recipient`, `cert_street`, `cert_city`, `cert_country_id` |
| `cert_recipient`, `cert_street`, `cert_street2`, `cert_city`, `cert_state_name`, `cert_zip` | string | theo trên | |
| `cert_country_id` | int | theo trên | |
| `schedule_ids` | int[] | có, ≥ 1 | chỉ lịch có `selectable: true` |
| `subject_modes` | object | khi `exam_mode = both` | `{"<schedule_id>": "online"\|"offline"}` |

Tối đa 10 thí sinh mỗi đơn. Chuỗi tối đa 255 ký tự, ký tự NUL bị bỏ.

### GET `/api/intl/v1/orders/<order_code>?token=<access_token>`

Chỉ đọc được đơn do API tạo. Token sai, thiếu, hoặc mã không tồn tại → cùng một `404`.
Không trả email, điện thoại hay số giấy tờ.

```json
{"order_code": "INTT202612110001", "payment_state": "unpaid", "amount_due_vnd": 520000,
 "reference_total": 20.0, "reference_currency": "USD",
 "settlement_total": 520000.0, "settlement_currency": "VND", "fx_rate": 26000.0,
 "contact_name": "Tan Mei Ling",
 "candidates": [{"name": "Lim Wei Jie", "sbd": null, "payment_state": "unpaid",
                 "subjects": ["Mathematics"], "reference_total": 20.0}]}
```

`payment_state` của đơn: `unpaid` / `partial` / `paid`. Token nằm trong URL nên đừng log
URL đầy đủ ở phía amsio.org.

### POST `/api/intl/v1/orders/<order_code>/payments`

Tạo giao dịch provider `payoo` cho phần còn phải trả. Số tiền do Odoo tính.

```json
{"token": "<access_token>"}
```

```json
{"txn_ref": "INTT202612110001_A1B2C3D4", "amount_vnd": 520000,
 "reference_amount_usd": 20.0, "reference_currency": "USD", "fx_rate": 26000.0,
 "ttl_minutes": 15, "order_code": "INTT202612110001"}
```

- `txn_ref` **chỉ gồm `[A-Za-z0-9_]`, tối đa 32 ký tự**: dùng làm mã đơn gửi Payoo.
- Bấm lại trong hạn (`ttl_minutes`) với cùng số tiền → trả lại cùng giao dịch.
- `404` sai token. `422 payment_unavailable`: Payoo chưa bật, hết khoản phải trả, đơn chưa chốt giá.

### POST `/api/intl/v1/payments/<txn_ref>/result`

amsio.org gọi **sau khi đã tự kiểm chữ ký IPN của Payoo**. Odoo không kiểm chữ ký Payoo.

```json
{"status": "success", "amount_vnd": 520000, "provider_reference": "PAYOO-123456",
 "payment_method": "CC", "card_type": "VISA", "purchase_date": "20261211101500"}
```

| Field | Ghi chú |
|---|---|
| `status` | `success` hoặc `failed` |
| `amount_vnd` | số > 0; với `failed` được bỏ trống (dùng số tiền giao dịch) |
| `provider_reference` | bắt buộc khi `success`; duy nhất theo giao dịch |
| `payment_method`, `card_type`, `purchase_date` | tuỳ chọn, ≤ 64/64/32 ký tự |

Chuỗi có ≥ 12 chữ số liền (giống số thẻ) bị loại bỏ. **Không gửi số thẻ.**

Luôn trả HTTP `200` cho 4 kết quả sau:

| `result` | Ý nghĩa |
|---|---|
| `ok` | Đã ghi nhận (success → đăng ký thành "Đã thanh toán"; failed → giao dịch `failed`) |
| `already_confirmed` | Giao dịch đã thành công trước đó. **Không ghi tiền lần hai** |
| `invalid_amount` | Số tiền khác giao dịch → giao dịch chuyển `error`, đối soát `mismatch`, không ghi tiền |
| `not_found` | Không có giao dịch Payoo mang mã này |

Gọi lặp lại cùng dữ liệu an toàn (idempotent). `422 validation_error` khi body sai;
`409 provider_reference_conflict` khi `provider_reference` đã thuộc giao dịch khác.

## 4. Luồng đề xuất cho amsio.org

1. `GET /programs`, `GET /countries` → dựng form; `POST /quote` ở bước xem lại.
2. Sinh `submit_token` khi bắt đầu phiên → `POST /orders` khi xác nhận (gọi lại an toàn nếu mất mạng).
3. Lưu `order_code` + `access_token`. `POST /orders/<code>/payments` → lấy `txn_ref`, `amount_vnd`
   → tạo đơn Payoo bằng `txn_ref`.
4. Nhận IPN Payoo → kiểm chữ ký → `POST /payments/<txn_ref>/result`. Chỉ coi là đã thanh toán
   khi Odoo trả `ok` hoặc `already_confirmed`.
5. Trang đơn: `GET /orders/<code>?token=…`.

## 5. Bảo mật và giới hạn đã biết

- Khoá API ở `ir.config_parameter`, không có trong mã nguồn hay test (test sinh khoá ngẫu nhiên).
- Odoo không lưu số thẻ; `last_callback_data` chỉ giữ các khoá đã lọc.
- Đơn tạo qua form amsio.io không đọc được qua API (`404`), và ngược lại.
- **Chưa có giới hạn tần suất (rate limit)** trên API: nên đặt ở reverse proxy / Vercel nếu cần.
- Chỉ nhận Payoo bằng **VND**.
- Provider `payoo` bị ẩn ở trang đơn amsio.io và route `/register/international/order/<name>/pay`
  từ chối; Payoo chỉ chạy qua amsio.org.
- Link trong email của đơn API dùng `partner_order_url`; đơn từ form Odoo giữ nguyên link cũ.
