import { useState, useEffect, useCallback } from 'react';
import { fetchReviewsByProduct, submitReview } from './data/reviews';
import './ReviewSection.css';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

function ReviewSection({ productId }) {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [lightbox, setLightbox] = useState(null);

  // Form State
  const [rating, setRating] = useState(5);
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [files, setFiles] = useState([]);
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    const data = await fetchReviewsByProduct(productId);
    setReviews(data || []);
    setLoading(false);
  }, [productId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadReviews();
    });
    return () => {
      cancelled = true;
    };
  }, [loadReviews]);

  const handleFileChange = (e) => {
    const selectedFiles = Array.from(e.target.files);
    setFormError('');

    const invalidFile = selectedFiles.find((f) => f.size > MAX_FILE_SIZE);
    if (invalidFile) {
      setFormError(`File ${invalidFile.name} exceeds the 10MB limit.`);
      setFiles([]);
      e.target.value = '';
      return;
    }

    setFiles(selectedFiles);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !comment.trim()) {
      setFormError('Please fill out your name and comment.');
      return;
    }

    setIsSubmitting(true);
    setFormError('');

    const result = await submitReview({
      productId,
      name,
      rating,
      comment,
      files,
    });

    if (result.success) {
      setShowForm(false);
      setRating(5);
      setName('');
      setComment('');
      setFiles([]);
      loadReviews();
    } else {
      setFormError(result.error || 'Failed to submit review. Please try again.');
    }

    setIsSubmitting(false);
  };

  const averageRating =
    reviews.length > 0
      ? (reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length).toFixed(1)
      : 0;

  const renderStars = (ratingValue) => {
    return Array.from({ length: 5 }).map((_, i) => (
      <span key={i} className={i < ratingValue ? 'star filled' : 'star'}>
        ★
      </span>
    ));
  };

  return (
    <section className="pdp-reviews-section pdp-section-container narrow">
      <div className="pdp-section-header center">
        <h2 className="pdp-heading">Customer Reviews</h2>
      </div>

      {reviews.length > 0 ? (
        <div className="reviews-summary-flex">
          <div className="rating-big">
            <span className="avg-num">{averageRating}</span>
            <div className="stars-wrap">{renderStars(Math.round(averageRating))}</div>
            <span className="review-count">
              Based on {reviews.length} review{reviews.length !== 1 ? 's' : ''}
            </span>
          </div>

          <div className="rating-progress-bars">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = reviews.filter((r) => Math.round(r.rating) === star).length;
              const pct = reviews.length > 0 ? (count / reviews.length) * 100 : 0;
              return (
                <div className="progress-row" key={star}>
                  <span className="star-label">
                    {'★'.repeat(star)}
                    {'☆'.repeat(5 - star)}
                  </span>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${pct}%` }}></div>
                  </div>
                  <span className="pct-label">{Math.round(pct)}%</span>
                </div>
              );
            })}
          </div>

          <div className="review-actions">
            <button className="write-review-btn" onClick={() => setShowForm(!showForm)}>
              {showForm ? 'Cancel' : 'Write a Review'}
            </button>
          </div>
        </div>
      ) : (
        <div className="reviews-empty-state">
          <div className="reviews-empty-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="40" height="40">
              <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
            </svg>
          </div>
          <h3 className="reviews-empty-title">Be the first to share your experience</h3>
          <p className="reviews-empty-desc">Tried this pickle? We&apos;d love to hear what you think.</p>
          <button className="write-review-btn" onClick={() => setShowForm(!showForm)}>
            {showForm ? 'Cancel' : '✍️ Write a Review'}
          </button>
        </div>
      )}

      {showForm && (
        <form className="review-form" onSubmit={handleSubmit}>
          <h3>Write your review</h3>

          {formError && <div className="form-error">{formError}</div>}

          <div className="form-group">
            <label>Rating</label>
            <div className="rating-input">
              {[1, 2, 3, 4, 5].map((star) => (
                <span
                  key={star}
                  className={`star-select ${rating >= star ? 'active' : ''}`}
                  onClick={() => setRating(star)}
                >
                  ★
                </span>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label>Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              required
            />
          </div>

          <div className="form-group">
            <label>Review</label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Tell us about your experience..."
              rows="4"
              required
            ></textarea>
          </div>

          <div className="form-group">
            <label>Attach Media (Images / Videos, Max 10MB)</label>
            <input
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleFileChange}
            />
            {files.length > 0 && <span className="file-count">{files.length} file(s) selected</span>}
          </div>

          <button type="submit" className="submit-review-btn" disabled={isSubmitting}>
            {isSubmitting ? 'Submitting...' : 'Submit Review'}
          </button>
        </form>
      )}

      <div className="reviews-list">
        {loading ? (
          <p className="loading-text">Loading reviews...</p>
        ) : reviews.length === 0 ? (
          <p className="empty-text">No reviews yet. Be the first to review this product!</p>
        ) : (
          reviews.map((review) => {
            const reviewerName = review.author_name || review.name || 'Customer';
            const mediaList = Array.isArray(review.media_urls) ? review.media_urls : [];

            return (
              <div key={review.id} className="review-card">
                <div className="review-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="reviewer-name">{reviewerName}</span>
                    {review.verified_purchase && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          color: '#0a5a32',
                          background: '#eaf3ee',
                          border: '1px solid #cbe0d3',
                          borderRadius: 999,
                          padding: '2px 8px',
                        }}
                      >
                        ✓ Verified Buyer
                      </span>
                    )}
                  </div>
                  <span className="review-date">
                    {new Date(review.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                </div>

                <div className="review-stars">{renderStars(review.rating)}</div>
                <p className="review-comment">{review.comment}</p>

                {mediaList.length > 0 && (
                  <div className="review-media-grid">
                    {mediaList.map((url, i) => {
                      const isVideo = /\.(mp4|webm|ogg)$/i.test(url);
                      return isVideo ? (
                        <video
                          key={i}
                          src={url}
                          controls
                          className="review-media-item"
                          style={{ cursor: 'pointer' }}
                        />
                      ) : (
                        <img
                          key={i}
                          src={url}
                          alt={`Review attachment by ${reviewerName}`}
                          className="review-media-item"
                          style={{ cursor: 'pointer' }}
                          onClick={() => setLightbox({ url, reviewerName })}
                        />
                      );
                    })}
                  </div>
                )}

                {review.admin_reply && (
                  <div
                    style={{
                      marginTop: 14,
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: '#f6f8f6',
                      borderLeft: '3px solid #0a5a32',
                      fontSize: '0.85rem',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 4,
                      }}
                    >
                      <strong style={{ color: '#0a5a32', fontSize: '0.78rem' }}>
                        Swadyum Team
                      </strong>
                      {review.admin_replied_at && (
                        <span style={{ color: '#52645a', fontSize: '0.72rem' }}>
                          {new Date(review.admin_replied_at).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      )}
                    </div>
                    <p style={{ margin: 0, color: '#112018', lineHeight: 1.5 }}>{review.admin_reply}</p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(17, 32, 24, 0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#fff',
              borderRadius: 14,
              padding: 12,
              maxWidth: '90vw',
              maxHeight: '85vh',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              style={{
                position: 'absolute',
                top: 8,
                right: 8,
                width: 30,
                height: 30,
                borderRadius: 999,
                border: 'none',
                background: '#112018',
                color: '#fff',
                cursor: 'pointer',
                fontWeight: 700,
              }}
            >
              ✕
            </button>
            <img
              src={lightbox.url}
              alt={`Photo by ${lightbox.reviewerName}`}
              style={{ maxWidth: '82vw', maxHeight: '76vh', borderRadius: 10, display: 'block' }}
            />
          </div>
        </div>
      )}
    </section>
  );
}

export default ReviewSection;
