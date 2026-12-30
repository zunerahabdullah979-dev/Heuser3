Lost & Found Vision

1. Project Overview

Lost & Found Vision is a browser-based computer vision application integrated into the existing CartoonVerse website. It helps users organise and identify lost and found items using image-based object detection.

The goal is to make reporting and finding misplaced belongings easier through an accessible web interface.

2. Main Features

- Upload an image of a lost or found item.
- AI-based object detection directly in the browser.
- Categories for Bottles, Bags, Upper Wear and Others.
- Search and filter saved items.
- Store and manage found-item records.
- Responsive interface for desktop and mobile.
- Privacy-focused image processing.

3. Computer Vision Implementation

The application uses browser-side machine learning models and JavaScript-based detection.

The supported categories include:

- Bottles: General bottle detection.
- Bags: Backpacks, handbags, tote bags and similar bags.
- Upper Wear: Clothing such as hoodies and sweaters.
- Others: Items that do not belong to the main categories.

The application is designed to perform image prediction on the user's device rather than uploading images to a cloud-based prediction service.

4. Dataset and Training

The bottle model was trained using the Roboflow Universe dataset:

- Dataset: "otomat/waste-beverage-bottles"
- Version: 4
- Training images: 8,552
- Validation images: 1,040
- Test images: 528
- Model: YOLO26n
- Training duration: 30 epochs

Additional category models were developed for upper wear and other object categories.

5. Model Size and Performance

- Total deployed model and runtime asset size: approximately 42.1 MB.
- Assignment limit: 50 MB.
- Bottle model validation performance:
  - mAP@50: 0.97
  - mAP@50–95: 0.843

These bottle-model metrics do not represent the overall accuracy of the complete application. Real-world detection can vary depending on image quality, object appearance and background.

6. Privacy

- Image prediction is designed to run locally in the browser.
- Images are not sent to an external cloud prediction service.
- The application uses browser-side processing to support user privacy.

7. Limitations

- Similar-looking objects may sometimes be misclassified.
- Detection can be affected by lighting, image quality and background clutter.
- Unusual angles or partially visible objects may reduce prediction reliability.
- Model loading may take longer on slower devices.

8. Technologies Used

- HTML
- CSS
- JavaScript
- Python
- Flask
- ONNX Runtime
- MediaPipe
- Computer Vision and Machine Learning

9. AI Tools and Development Assistance

AI-assisted development tools used during the project include:

- ChatGPT
- Google Antigravity
- OpenAI Codex

These tools assisted with development, debugging, testing and improvements to the application.

10. Conclusion

Lost & Found Vision combines browser-based computer vision with a practical lost-and-found management interface. It aims to provide an accessible, privacy-conscious solution for identifying and organising misplaced belongings.
